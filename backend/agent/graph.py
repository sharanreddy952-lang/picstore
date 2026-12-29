"""LangGraph ReAct agent: model <-> tools loop with timeouts, error containment and history trimming."""
from __future__ import annotations

import asyncio
import json
import logging

from langchain_core.messages import AIMessage, SystemMessage, ToolMessage, trim_messages
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import ToolException
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, MessagesState, StateGraph

from ..config import get_settings
from .prompts import system_prompt
from .tools import ALL_TOOLS

log = logging.getLogger("wraply.agent")


def build_agent(checkpointer):
    s = get_settings()
    by_name = {t.name: t for t in ALL_TOOLS}
    # Nothing is stored at OpenAI, so reasoning has to travel with the history (encrypted) between tool calls.
    reasoning = {"reasoning": {"effort": "low"}, "include": ["reasoning.encrypted_content"]}
    model = ChatOpenAI(
        model=s.agent_model, api_key=s.openai_api_key, max_retries=3, timeout=45,
        max_tokens=s.agent_max_tokens, use_responses_api=True, store=False,
        **(reasoning if s.agent_model.startswith(("gpt-5", "gpt-6")) else {}),
    ).bind_tools(ALL_TOOLS)

    async def call_model(state: MessagesState, config: RunnableConfig) -> dict:
        history = trim_messages(
            state["messages"],
            strategy="last",
            token_counter=len,  # counts messages; swap for a token counter if you prefer
            max_tokens=s.agent_max_history,
            start_on="human",
            end_on=("human", "tool"),
            include_system=False,
        )
        reply = await model.ainvoke([SystemMessage(system_prompt()), *history], config)
        return {"messages": [reply]}

    async def run_tools(state: MessagesState, config: RunnableConfig) -> dict:
        last = state["messages"][-1]
        assert isinstance(last, AIMessage)
        out: list[ToolMessage] = []
        for call in last.tool_calls:
            name, cid = call["name"], call["id"]
            tool = by_name.get(name)
            if tool is None:
                out.append(ToolMessage(f"Unknown tool '{name}'.", tool_call_id=cid, name=name, status="error"))
                continue
            try:
                result = await asyncio.wait_for(tool.ainvoke(call["args"], config), s.agent_tool_timeout)
                content = result if isinstance(result, str) else json.dumps(result, default=str)
                out.append(ToolMessage(content, tool_call_id=cid, name=name))
            except ToolException as e:
                out.append(ToolMessage(f"Error: {e}", tool_call_id=cid, name=name, status="error"))
            except asyncio.TimeoutError:
                out.append(ToolMessage("Error: the tool timed out.", tool_call_id=cid, name=name, status="error"))
            except Exception as e:  # bad arguments, bugs
                log.exception("tool %s failed", name)
                out.append(ToolMessage(f"Error: could not run {name} ({type(e).__name__}).",
                                       tool_call_id=cid, name=name, status="error"))
        return {"messages": out}

    def route(state: MessagesState) -> str:
        last = state["messages"][-1]
        return "tools" if isinstance(last, AIMessage) and last.tool_calls else END

    g = StateGraph(MessagesState)
    g.add_node("model", call_model)
    g.add_node("tools", run_tools)
    g.add_edge(START, "model")
    g.add_conditional_edges("model", route, {"tools": "tools", END: END})
    g.add_edge("tools", "model")
    return g.compile(checkpointer=checkpointer)

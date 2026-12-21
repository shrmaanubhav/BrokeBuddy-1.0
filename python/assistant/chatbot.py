from assistant.agents.budget_agent import Budget
from assistant.agents.expense_agent import ExpenseAgent
from assistant.graph import build_graph
from assistant.prompts import build_response_chains
from assistant.state import default_state, normalize_history

from assistant.llm import llm


class ChatBot:
    """
    One instance is shared by every request in the process.

    It must only hold resources that are the same for all users (LLM clients,
    prompt chains, stateless agents). Anything about a user or a conversation
    lives in the per-request state built in respond_using_graph.
    """

    def __init__(self):
        self.llm = None

        self.response_chains = {}

        self.agents = {
            "expenses": ExpenseAgent(),
            "budget": Budget(),
        }

    def initialize(self):
        self.llm = llm
        self.response_chains = build_response_chains(self.llm)

    def respond_using_graph(
        self,
        expense_df,
        query,
        budget_df=None,
        context=None,
        history=None,
    ):
        state = default_state()
        state["query"] = query
        state["context"] = context
        state["history"] = normalize_history(history)

        graph = build_graph(
            self,
            expense_df,
            budget_df,
        )

        result = graph.invoke(state)

        return result["response"]

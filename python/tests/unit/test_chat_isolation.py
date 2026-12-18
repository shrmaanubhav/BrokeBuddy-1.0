"""Each chat request must run on its own state: no user can see another's history."""
from concurrent.futures import ThreadPoolExecutor

from assistant.nodes import DEFAULT_RESPONSE
from services.chatbot_service import chatbot

PREVIOUS_TURN = [{"query": "how much last week", "response": "Rs 500", "action": "expenses"}]


def test_shared_chatbot_holds_no_per_user_data():
    assert not hasattr(chatbot, "history")
    assert not hasattr(chatbot, "state")


def test_one_users_turn_never_reaches_another_users_prompt(llm_stub, expense_df):
    chatbot.respond_using_graph(expense_df, "user A secret rent question", None)
    chatbot.respond_using_graph(expense_df, "user B question", None)

    assert llm_stub.last_prompt["history"] == ""


def test_supplied_history_is_formatted_into_the_prompt(llm_stub, expense_df):
    chatbot.respond_using_graph(expense_df, "spend details", None, history=PREVIOUS_TURN)

    assert llm_stub.last_prompt["history"] == "User: how much last week\nAssistant: Rs 500"


def test_history_is_trimmed_to_last_three_turns(llm_stub, expense_df):
    history = [
        {"query": f"q{i}", "response": f"r{i}", "action": "expenses"} for i in range(6)
    ]

    chatbot.respond_using_graph(expense_df, "spend now", None, history=history)

    text = llm_stub.last_prompt["history"]
    assert "q2" not in text
    assert all(f"q{i}" in text for i in (3, 4, 5))


def test_follow_up_reuses_this_users_last_action(llm_stub, expense_df):
    chatbot.respond_using_graph(expense_df, "and the week before?", None, history=PREVIOUS_TURN)

    assert llm_stub.last_prompt["chain"] == "expenses"


def test_follow_up_is_not_routed_by_another_users_action(expense_df):
    chatbot.respond_using_graph(expense_df, "budget status please", None)  # another user

    response = chatbot.respond_using_graph(expense_df, "hi there", None)

    assert response == DEFAULT_RESPONSE


def test_budget_path_receives_history(llm_stub, expense_df):
    chatbot.respond_using_graph(expense_df, "budget check", None, history=PREVIOUS_TURN)

    assert llm_stub.last_prompt["chain"] == "budget"
    assert "Rs 500" in llm_stub.last_prompt["history"]


def test_concurrent_requests_stay_separate(llm_stub, expense_df):
    def run(i):
        history = [{"query": f"prev-{i}", "response": f"ans-{i}", "action": "expenses"}]
        response = chatbot.respond_using_graph(expense_df, f"query-{i}", None, history=history)
        return i, response

    with ThreadPoolExecutor(max_workers=16) as pool:
        results = list(pool.map(run, range(64)))

    assert all(response.endswith(f"query-{i}") for i, response in results)

    for prompt in llm_stub.prompts:
        request_number = prompt["query"].split("-")[1]
        assert prompt["history"] == f"User: prev-{request_number}\nAssistant: ans-{request_number}"

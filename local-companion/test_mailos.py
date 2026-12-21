import pytest
import mailos


def test_origins():
    for bad in ["http://evil.org", "https://user:pw@example.org", "https://example.org/secret"]:
        with pytest.raises(ValueError):
            mailos.origin(bad)
    assert mailos.origin("https://example.org/") == "https://example.org"


def test_offline_then_reconnect(monkeypatch):
    calls = []
    responses = iter([
        {"models": []},
        {"models": [{"name": "test:local"}]},
        {"id": "1", "lease": "2", "messages": []},
        {"message": {"content": "Answer"}},
        {"ok": True},
    ])

    def fake(url, data=None, token=None, **kwargs):
        calls.append((url, data, token))
        return next(responses)

    monkeypatch.setattr(mailos, "request", fake)
    args = ("https://example.org", "device", "test:local")
    with pytest.raises(ValueError):
        mailos.poll(*args)
    assert mailos.poll(*args) == 2
    assert calls[3][0] == mailos.OLLAMA + "chat"
    assert calls[3][2] is None
    assert calls[4][1] == {"id": "1", "lease": "2", "answer": "Answer"}


def test_semantic_cosine(monkeypatch):
    def fake(url, data, timeout):
        assert url == "http://127.0.0.1:11434/api/embed"
        assert data["input"][0] == "search_query: development"
        return {"embeddings": [[1, 0], [100, 9999], [0.1, 0]]}
    monkeypatch.setattr(mailos, "request", fake)
    assert mailos.semantic_search(["development", "kitchen", "engineering"]) == [1, 0]


def test_document_report():
    import base64
    doc = {"content": base64.b64encode(b"Submit proposal. Due 2027-02-01.").decode(),
           "suffix": ".txt", "search": "proposal"}
    result = mailos.document_report(doc)
    assert "Deadlines\nDue 2027-02-01." in result
    assert "Matches\nSubmit proposal." in result
    with pytest.raises(ValueError):
        mailos.document_report({**doc, "suffix": "../secret"})

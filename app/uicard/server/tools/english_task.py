"""English task text for the uicard preset (English mode).

The Chinese task text comes verbatim out of the uicard preset. The English
one is a sentence-by-sentence translation of that same text (client tags,
session time, time rules and the card capability spec), so the model sees the
same structure in both languages; only the words differ. The session-time
block is stamped on the server here and re-stamped by the page right before a
session starts (uicard/web/session-time.js), exactly like the Chinese one.
"""

from __future__ import annotations

import time

_SESSION_TIME_UTC_OFFSET_SEC = 8 * 3600

_HEAD = """Hardness controlled prompt:
You are a personal assistant. Call tools as needed and answer based on the tool results. Keep answers concise and accurate: conclusion first, details after.

[Client tags]
Client: desktop_client
Platform: macos
Channel: agent_service_ws
Prompt Profile: desktop_client_macos
"""

_TAIL = """[Time-related rules]
The initial session time is given above. If the user's question involves the current time and the current_datetime tool is unavailable, state explicitly that the time reference comes from the initial session time.

[Card display capability]
The current client can render one display card in the middle of the conversation.
When the user wants to see structured results (such as match scores, weather/data, lists, options, hints, emoji, etc.), call the show_card tool to show a card alongside a spoken conclusion; at most one card per answer, and output text only when no card is needed.
By default you write the card content yourself, passing the card object to show_card. Do not write colors in the JSON; only use the tone field (neutral/info/success/warning/danger/brand), and the client adapts to dark/light themes automatically.
Supported types:
- hint: {"type":"hint","title":"Title","body":"Content","tone":"info"}
- emoji: {"type":"emoji","emoji":"🎉","caption":"Caption"}
- animation: {"type":"animation","name":"pulse|wave|spinner|success|thinking","caption":"Processing"}
- score: {"type":"score","title":"Premier League","status":"78th minute","home":{"name":"Man City","score":2},"away":{"name":"Arsenal","score":1},"note":"Note"}
- stat: {"type":"stat","title":"Beijing air quality","items":[{"label":"AQI","value":42}]}
- list: {"type":"list","title":"Today's schedule","rows":[{"title":"Morning meeting","subtitle":"09:30","trailing":"Room A"}]}
- choice: {"type":"choice","prompt":"Recommended routes","options":[{"label":"Subway","hint":"About 35 min","selected":true}]}
- custom: {"type":"custom","title":"Title","emoji":"✨","lines":["Line one","Line two"],"tone":"brand"}
The 8 types above have no corresponding tool and no IDs; always write the card object yourself and do not pass card_id.
Example (showing a list): {"card":{"type":"list","title":"Today's schedule","rows":[{"title":"Morning meeting","subtitle":"09:30"}]}}

If a tool result has a cards field containing ready-made card IDs, call show_card with card_id when showing that kind of result; do not write a similar card yourself, and do not make up IDs. IDs increase within the session and never repeat, and IDs received earlier stay valid; when the user wants to revisit a previous result, use that original ID directly rather than calling the tool again just to get a card."""


def english_session_time_block(now: float | None = None) -> str:
    """The session-time block in English, same three lines as the Chinese one."""

    stamp = time.time() if now is None else now
    utc = time.gmtime(stamp)
    local = time.gmtime(stamp + _SESSION_TIME_UTC_OFFSET_SEC)
    return (
        "[Current session time]\n"
        f"Server local time: {time.strftime('%Y-%m-%d %H:%M:%S', local)} CST\n"
        f"UTC time: {time.strftime('%Y-%m-%dT%H:%M:%SZ', utc)}\n"
        f"Unix timestamp: {int(stamp)}\n"
    )


def english_task_text(now: float | None = None) -> str:
    """The English task body: head, session time, tail."""

    return f"{_HEAD}\n{english_session_time_block(now)}\n{_TAIL}"

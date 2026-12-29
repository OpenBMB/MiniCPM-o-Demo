FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    BOARD_CASE_FOLDER=/app/assets/scene-presets/board \
    SUBAGENT_DATA_ROOT=/app/assets/scene-presets/subagent \
    STANDALONE_DATA_ROOT=/app/assets/scene-presets/standalone \
    BOARD_IMAGE_DOWNLOAD_DIR=/tmp/o5web-demo-board-live-image-downloads

WORKDIR /app

COPY gallery/requirements.txt /app/gallery/requirements.txt
RUN pip install --no-cache-dir -r /app/gallery/requirements.txt

COPY gallery/ /app/gallery/
COPY board/ /app/board/
COPY rejection/ /app/rejection/
COPY standalone/ /app/standalone/
COPY subagent/ /app/subagent/
COPY uicard/ /app/uicard/
COPY shared/ /app/shared/
COPY assets/scene-presets/ /app/assets/scene-presets/

RUN mkdir -p /app/board/server/tools/display_object_on_board/live_image_downloads \
    && useradd --create-home --uid 10001 app \
    && chown -R app:app /app

USER app
EXPOSE 10032

CMD ["python", "-m", "gallery.server", "--host", "0.0.0.0", "--port", "10032"]

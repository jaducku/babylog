# babylog

아기의 수유·기저귀·수면·성장·병원 기록을 가족이 함께 남기는 프로젝트.

| 폴더 | 내용 |
|---|---|
| [`mcp/`](mcp/) | **원격 MCP 서버** — Claude 앱 등 에이전트에 커넥터로 붙여서 말로 기록하고 묻는다 (현재 주력) |
| [`deploy/`](deploy/) | Dockge / docker compose 로 MCP 서버를 띄우는 스택 파일 |
| [`supabase/`](supabase/) | MCP 서버가 쓰는 Supabase(Postgres) 스키마 |
| [`web/`](web/) | 이전에 만든 모바일 웹앱 (보관용, localStorage 기반 — 지금 MCP 서버와 연결되어 있지 않음) |

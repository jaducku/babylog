# baby-log

## 브랜치 규칙

- `main`: 운영(배포) 브랜치. `dev`에서 확인이 끝난 변경만 머지한다. `main`에 직접 커밋하지 않는다.
- `dev`: 개발 통합 브랜치. 모든 작업 브랜치는 `dev`에서 파생하고 `dev`로 머지한다.
- 작업 브랜치: `dev`에서 만들고, 끝나면 `dev`로 PR/머지한다.

## 배포 (Railway)

- 프로젝트: `baby-log` (워크스페이스 SRM-DEV)
- 환경은 `production` 하나만 쓴다. `main` 브랜치에서 배포한다.
- `dev` 브랜치는 Railway에 배포하지 않는다.

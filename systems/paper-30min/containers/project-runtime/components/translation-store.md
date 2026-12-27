---
type: C4 Component
title: 译文索引与缓存
status: stable
groma:
  id: translation-store
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/translation/store.ts
    - scanner: typescript
      file: app/src/main/translation/files.ts
    - scanner: typescript
      file: app/src/main/translation/migrate.ts
      symbol: inheritTranslations
    - scanner: typescript
      file: app/src/main/translation/response-cache.ts
description: 保存译文、进度和响应缓存，基于新正文重新核对可继承内容。
---

---
type: C4 Component
title: 正文版本发布
status: stable
groma:
  id: revision-publication
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/revision-publication.ts
      symbol: publishRevision
description: 提交新版本时协调核验记录、译文和批注的继承。
---

导入、修正与合并共用发布入口。向 commitRevision 提供版本迁移回调，依次核对核验记录、译文与批注，避免直接沿用旧版本位置。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/revision-publication.ts](../../../../../../app/src/main/revision-publication.ts) | [app/src/main/project-core.ts](../../../../../../app/src/main/project-core.ts) | 提交正文版本 | commitRevision |
| [app/src/main/revision-publication.ts](../../../../../../app/src/main/revision-publication.ts) | [app/src/main/pdf/verification.ts](../../../../../../app/src/main/pdf/verification.ts) | 继承核验记录 | inheritVerification |
| [app/src/main/revision-publication.ts](../../../../../../app/src/main/revision-publication.ts) | [app/src/main/translation/migrate.ts](../../../../../../app/src/main/translation/migrate.ts) | 继承有效译文 | inheritTranslations |
| [app/src/main/revision-publication.ts](../../../../../../app/src/main/revision-publication.ts) | [app/src/main/annotations/migrate.ts](../../../../../../app/src/main/annotations/migrate.ts) | 迁移批注 | inheritAnnotations |

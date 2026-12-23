import { inheritAnnotations } from "./annotations/migrate.js";
import { inheritVerification } from "./pdf/verification.js";
import { commitRevision, type CommitRevisionInput, type ProjectCommitHooks } from "./project-core.js";
import { inheritTranslations } from "./translation/migrate.js";

export function publishRevision(input: CommitRevisionInput, hooks: ProjectCommitHooks = {}) {
  return commitRevision(input, hooks, async (transition) => {
    await inheritVerification(transition);
    await inheritTranslations(transition);
    await inheritAnnotations(transition);
  });
}

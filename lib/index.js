import { Config, PI_AI_NAMESPACE, SETTINGS_NAMESPACE } from '../src/model-update-config.js';

/**
 * Host half of the first milestone. The settings fields are deliberately
 * volatile: DSH's official Settings service owns persistence and revisioned
 * writes, while the ordinary profile config remains untouched.
 */
export function apply(ctx) {
  ctx.inject(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber));
  });
}

export { Config, PI_AI_NAMESPACE, SETTINGS_NAMESPACE };

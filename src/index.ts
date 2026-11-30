export * from './normalize/index.js';
export { evaluate, explain } from './wards/evaluate.js';
export { compileRules, isSafeRegex, loadRules, renderRulesModule, validateRule, RuleError } from './wards/loader.js';
export { CANARY_PREFIX, findSecretShaped } from './wards/secrets.js';
export { decideHookPayload, formatBlockLine, runHook } from './wards/hook.js';
export type { HookDecision, HookIO, HookOptions } from './wards/hook.js';
export type { AttackClass, CompiledRuleSet, Decision, Predicate, RuleExplain, WardRule } from './wards/types.js';

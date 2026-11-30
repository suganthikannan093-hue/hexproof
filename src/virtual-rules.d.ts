// Provided at build time by scripts/build-hook.mjs (compiled rules from wards/rules/*.json).
declare module 'hexproof:rules' {
  import type { CompiledRuleSet } from './wards/types.js';
  const rules: CompiledRuleSet;
  export default rules;
}

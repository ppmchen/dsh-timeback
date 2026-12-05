/**
 * Model-visible context injected by timeback for workspace constraints.
 * Declared here so DSH's MessageSourceMap accepts the producer kind in
 * typed consumers; runtime validation only requires a non-empty kind.
 */
declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'timeback-workspace-constraints': {
      kind: 'timeback-workspace-constraints'
      form: 'instructions'
      workspace?: string
    }
  }
}
export {}

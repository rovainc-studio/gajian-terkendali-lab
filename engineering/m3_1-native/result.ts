/** Stable validation data for callers to translate and associate with an input. */
export type ValidationFailure<Code extends string, Field extends string> = Readonly<{
  ok: false;
  error: Readonly<{ code: Code; field: Field }>;
}>;

export type ValidationResult<Value, Code extends string, Field extends string> =
  | Readonly<{ ok: true; value: Value }>
  | ValidationFailure<Code, Field>;

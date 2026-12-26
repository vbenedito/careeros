/** The LLM stack (ADR-0016, DGN-37..43). Import only this file, and only from a route handler. */
import "server-only";

export { type GenerateDeps, type GenerateFailure, type GenerateResult, generate } from "./generate";
export { databaseLlmCallStore } from "./store";
export type { LlmTaskName } from "./tasks";
export type { LlmCallRecord, LlmCallStatus, LlmCallStore } from "./types";

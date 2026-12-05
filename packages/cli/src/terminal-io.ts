import { createInterface } from "node:readline/promises";
import type { Readable, Writable } from "node:stream";
import type { CliIo } from "./cli.js";

export type TerminalInterrupt = "eof" | "sigint";

export function terminalExitCode(code: number, interrupt: TerminalInterrupt | undefined): number {
  return interrupt === "sigint" ? 130 : code;
}

interface QuestionReader {
  question(prompt: string): Promise<string>;
  on(event: "line", listener: (line: string) => void): unknown;
  on(event: "close", listener: () => void): unknown;
  close(): void;
}

interface TerminalIoOptions {
  readonly input: Readable & { readonly isTTY?: boolean };
  readonly output: Writable;
  readonly error: Writable;
  readonly onInterrupt: (kind: TerminalInterrupt) => void;
  readonly open?: (options: { input: Readable; output: Writable }) => QuestionReader;
}

function interruption(error: unknown): TerminalInterrupt | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error.message === "Aborted with Ctrl+D") return "eof";
  if (error.message === "Aborted with Ctrl+C") return "sigint";
  return undefined;
}

export function createTerminalIo(options: TerminalIoOptions): CliIo {
  // A reader is open only while a prompt waits, so the terminal is in its normal mode (and Ctrl+C
  // interrupts) between prompts. Readline handles a whole chunk of input at once, though: lines and
  // an end of input that arrive with the answer are kept here for the next prompts, or they would
  // be lost with the reader and the next prompt would wait for input that already came.
  const early: string[] = [];
  let ended = false;
  const readLine = async (prompt: string): Promise<string | undefined> => {
    if (!options.input.isTTY) return undefined;
    const line = early.shift();
    if (line !== undefined) return line;
    if (ended) {
      options.onInterrupt("eof");
      return undefined;
    }
    const reader: QuestionReader = (options.open ?? createInterface)({
      input: options.input,
      output: options.output,
    });
    let open = true;
    reader.on("line", (extra) => {
      if (open) early.push(extra);
    });
    // Readline closes on the end of its input without settling the question it was asked, so that
    // close ends the prompt too, after any answer, Ctrl+C or Ctrl+D the same input settled it with.
    const endOfInput = new Promise<undefined>((resolve) => {
      reader.on("close", () => {
        if (!open) return;
        ended = true;
        setImmediate(resolve, undefined);
      });
    });
    try {
      const answer = await Promise.race([reader.question(prompt), endOfInput]);
      if (answer === undefined) options.onInterrupt("eof");
      return answer;
    } catch (error) {
      const kind = interruption(error);
      if (kind === undefined) throw error;
      // The reader closed on this interruption, not on input after an answer; the next prompt asks.
      ended = false;
      options.onInterrupt(kind);
      return undefined;
    } finally {
      open = false;
      reader.close();
    }
  };
  return {
    output: (line) => options.output.write(`${line}\n`),
    error: (line) => options.error.write(`${line}\n`),
    readLine,
    readApproval: readLine,
  };
}

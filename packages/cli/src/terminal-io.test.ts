import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createTerminalIo, terminalExitCode } from "./terminal-io.js";

function terminal() {
  return Object.assign(new PassThrough(), { isTTY: true });
}

describe("terminal approval input", () => {
  it("treats non-terminal input as EOF without opening readline", async () => {
    const stream = new PassThrough();
    const io = createTerminalIo({
      input: stream,
      output: stream,
      error: stream,
      onInterrupt: () => {},
      open: () => {
        throw new Error("readline should not open for piped input");
      },
    });
    await expect(io.readApproval("Approve? ")).resolves.toBeUndefined();
  });

  it.each([
    ["Aborted with Ctrl+D", "eof"],
    ["Aborted with Ctrl+C", "sigint"],
  ] as const)("translates %s into %s interruption", async (message, expected) => {
    const interruptions: string[] = [];
    let closed = false;
    const stream = terminal();
    const io = createTerminalIo({
      input: stream,
      output: stream,
      error: stream,
      onInterrupt: (kind) => interruptions.push(kind),
      open: () => ({
        question: async () => {
          throw new Error(message);
        },
        on: () => {},
        close: () => {
          closed = true;
        },
      }),
    });
    await expect(io.readApproval("Approve? ")).resolves.toBeUndefined();
    expect(interruptions).toEqual([expected]);
    expect(terminalExitCode(1, expected)).toBe(expected === "sigint" ? 130 : 1);
    expect(closed).toBe(true);
  });

  it("keeps lines and end of input that arrive with an earlier line", async () => {
    // A pasted or piped block reaches readline as one chunk: the first line answers the prompt, and
    // the rest must wait for the next prompts instead of going to a reader that is about to close.
    const stream = terminal();
    const interruptions: string[] = [];
    const io = createTerminalIo({
      input: stream,
      output: terminal(),
      error: terminal(),
      onInterrupt: (kind) => interruptions.push(kind),
    });
    const pending = Symbol("pending");
    const next = () =>
      Promise.race([
        io.readLine?.("> "),
        new Promise((resolve) => setTimeout(() => resolve(pending), 1000)),
      ]);
    const first = next();
    stream.write("hello\n/quit\n\x04");
    expect(await first).toBe("hello");
    expect(await next()).toBe("/quit");
    expect(await next()).toBeUndefined();
    expect(interruptions).toEqual(["eof"]);
  });

  it("treats the end of terminal input at a prompt as EOF", async () => {
    // Readline closes on the end of its input without settling the question it was asked.
    const stream = terminal();
    const interruptions: string[] = [];
    const io = createTerminalIo({
      input: stream,
      output: terminal(),
      error: terminal(),
      onInterrupt: (kind) => interruptions.push(kind),
    });
    const answer = io.readLine?.("> ");
    stream.end();
    expect(
      await Promise.race([answer, new Promise((resolve) => setTimeout(resolve, 1000, "pending"))]),
    ).toBeUndefined();
    expect(interruptions).toEqual(["eof"]);
  });

  it.each([
    ["\x04", "eof"],
    ["\x03", "sigint"],
  ] as const)("reports %j typed at a prompt as %s, once", async (key, expected) => {
    const stream = terminal();
    const interruptions: string[] = [];
    const io = createTerminalIo({
      input: stream,
      output: terminal(),
      error: terminal(),
      onInterrupt: (kind) => interruptions.push(kind),
    });
    const answer = io.readLine?.("> ");
    stream.write(key);
    expect(await answer).toBeUndefined();
    expect(interruptions).toEqual([expected]);
  });

  it("does not hide unrelated terminal I/O errors", async () => {
    const stream = terminal();
    const io = createTerminalIo({
      input: stream,
      output: stream,
      error: stream,
      onInterrupt: () => {},
      open: () => ({
        question: async () => {
          throw new Error("EIO: terminal disconnected unexpectedly");
        },
        on: () => {},
        close: () => {},
      }),
    });
    await expect(io.readApproval("Approve? ")).rejects.toThrow("EIO");
  });
});

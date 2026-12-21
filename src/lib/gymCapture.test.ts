import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleGymVideo, waitForMediaEvent } from "./gymCapture";

afterEach(() => vi.useRealTimers());

describe("gym video processing waits", () => {
  it("does not seek or draw until the first frame is decoded", async () => {
    const drawImage = vi.fn();
    const video = Object.assign(new EventTarget(), {
      duration: 3,
      videoWidth: 320,
      videoHeight: 240,
      currentTime: 0,
      removeAttribute: vi.fn(),
      load: vi.fn(),
    });
    vi.stubGlobal("document", {
      createElement: (name: string) =>
        name === "video"
          ? video
          : {
              getContext: () => ({ drawImage }),
              toDataURL: () => "data:image/jpeg;base64,test",
            },
    });
    vi.stubGlobal("URL", {
      createObjectURL: () => "blob:test",
      revokeObjectURL: vi.fn(),
    });
    try {
      const frames = sampleGymVideo({ type: "video/mp4" } as File, 2);
      video.dispatchEvent(new Event("loadedmetadata"));
      await Promise.resolve();
      expect(video.currentTime).toBe(0);
      expect(drawImage).not.toHaveBeenCalled();
      video.dispatchEvent(new Event("loadeddata"));
      for (let i = 0; i < 2; i++) {
        await vi.waitFor(() => expect(video.currentTime).toBeGreaterThan(i));
        video.dispatchEvent(new Event("seeked"));
      }
      expect(await frames).toHaveLength(2);
      expect(drawImage).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("resolves when metadata or a seek finishes and clears its timeout", async () => {
    vi.useFakeTimers();
    const target = new EventTarget();
    for (const event of ["seeked", "load", "loadedmetadata"]) {
      const ready = waitForMediaEvent(target, event);
      target.dispatchEvent(new Event(event));
      await ready;
    }
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects stalled decoding instead of leaving the screen busy indefinitely", async () => {
    vi.useFakeTimers();
    const target = new EventTarget();
    const remove = vi.spyOn(target, "removeEventListener");
    const result = expect(
      waitForMediaEvent(target, "loadedmetadata", 100)
    ).rejects.toThrow("video_processing_timeout");
    await vi.advanceTimersByTimeAsync(100);
    await result;
    expect(remove).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects decode errors without waiting for the timeout", async () => {
    vi.useFakeTimers();
    const target = new EventTarget();
    const result = expect(waitForMediaEvent(target, "seeked")).rejects.toThrow(
      "video_processing_failed"
    );
    target.dispatchEvent(new Event("error"));
    await result;
    expect(vi.getTimerCount()).toBe(0);
  });
});

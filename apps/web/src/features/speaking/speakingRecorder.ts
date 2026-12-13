export const SPEAKING_AUDIO_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/wav"
] as const;

export type SpeakingAudioActivityMonitor = {
  getSpeechDetected: () => boolean | undefined;
  getLevels: () => number[];
  dispose: () => void;
};

export type SpeakingAudioCapture = {
  recorder: MediaRecorder;
  stream: MediaStream;
  timeoutId: number;
  activityMonitor: SpeakingAudioActivityMonitor;
  requestId: string;
  startedAtMs: number;
  submitOnStop: boolean;
  resourcesDisposed?: boolean;
};

const clearCaptureResources = (capture: SpeakingAudioCapture) => {
  if (capture.resourcesDisposed) return;
  capture.resourcesDisposed = true;
  globalThis.clearTimeout(capture.timeoutId);
  capture.activityMonitor.dispose();
  capture.stream.getTracks().forEach((track) => track.stop());
};

/** Stop a user-ended recording and let its onstop handler submit the blob. */
export const stopSpeakingAudioCapture = (capture: SpeakingAudioCapture) => {
  capture.submitOnStop = true;
  if (capture.recorder.state === "recording") capture.recorder.stop();
};

/** Cancel a recording across a session-state boundary. Its blob must not be submitted. */
export const cancelSpeakingAudioCapture = (capture: SpeakingAudioCapture) => {
  capture.submitOnStop = false;
  clearCaptureResources(capture);
  if (capture.recorder.state === "recording") {
    try { capture.recorder.stop(); } catch { /* The stream is already being torn down. */ }
  }
};

export const disposeSpeakingAudioCapture = clearCaptureResources;

const SPEECH_ACTIVITY_THRESHOLD = 0.025;

/**
 * Detects whether the live microphone signal contains meaningful audio. This
 * is deliberately only a UX/mock-mode hint: production transcription still
 * decides whether the uploaded recording contains speech.
 */
export const createSpeakingAudioActivityMonitor = (stream: MediaStream): SpeakingAudioActivityMonitor => {
  if (typeof window === "undefined" || typeof window.AudioContext === "undefined") {
    return { getSpeechDetected: () => undefined, getLevels: () => [], dispose: () => undefined };
  }

  let audioContext: AudioContext | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let analyser: AnalyserNode | undefined;
  let frameId: number | undefined;
  let disposed = false;
  let speechDetected = false;
  let levels: number[] = [];

  try {
    audioContext = new window.AudioContext();
    source = audioContext.createMediaStreamSource(stream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 2_048;
    analyser.smoothingTimeConstant = 0.1;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const sample = () => {
      if (disposed || !analyser) return;
      analyser.getByteTimeDomainData(samples);
      let squaredTotal = 0;
      for (const sampleValue of samples) {
        const centered = (sampleValue - 128) / 128;
        squaredTotal += centered * centered;
      }
      const rms = Math.sqrt(squaredTotal / samples.length);
      if (rms >= SPEECH_ACTIVITY_THRESHOLD) speechDetected = true;
      const bucketCount = 12;
      const bucketSize = Math.max(1, Math.floor(samples.length / bucketCount));
      levels = Array.from({ length: bucketCount }, (_, bucketIndex) => {
        const start = bucketIndex * bucketSize;
        const end = Math.min(samples.length, start + bucketSize);
        let bucketSquaredTotal = 0;
        for (let index = start; index < end; index += 1) {
          const centered = (samples[index]! - 128) / 128;
          bucketSquaredTotal += centered * centered;
        }
        const bucketRms = Math.sqrt(bucketSquaredTotal / Math.max(1, end - start));
        return Math.min(1, bucketRms * 10);
      });
      frameId = window.requestAnimationFrame(sample);
    };
    void audioContext.resume().catch(() => undefined);
    frameId = window.requestAnimationFrame(sample);
  } catch {
    if (audioContext) void audioContext.close().catch(() => undefined);
    return { getSpeechDetected: () => undefined, getLevels: () => [], dispose: () => undefined };
  }

  return {
    getSpeechDetected: () => speechDetected,
    getLevels: () => [...levels],
    dispose: () => {
      disposed = true;
      if (frameId !== undefined) window.cancelAnimationFrame(frameId);
      source?.disconnect();
      analyser?.disconnect();
      void audioContext?.close().catch(() => undefined);
    }
  };
};

export const selectSpeakingAudioMimeType = (mediaRecorder: Pick<typeof MediaRecorder, "isTypeSupported"> | undefined = typeof MediaRecorder === "undefined" ? undefined : MediaRecorder) => {
  if (!mediaRecorder?.isTypeSupported) return "";
  return SPEAKING_AUDIO_MIME_TYPES.find((mimeType) => mediaRecorder.isTypeSupported(mimeType)) ?? "";
};

export const createSpeakingAudioRecorder = (stream: MediaStream, forUpload = false) => {
  if (typeof MediaRecorder === "undefined") throw new Error("MediaRecorder is not supported by this browser.");
  const mimeType = selectSpeakingAudioMimeType(MediaRecorder);
  if (mimeType) {
    try {
      // Use a speech bitrate for Opus uploads on shared school Wi-Fi.
      // Keep native audio settings for on-device recognition and other codecs.
      if (forUpload && mimeType.includes("opus")) {
        try {
          return { recorder: new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 }), mimeType };
        } catch { /* Retry with the browser's default bitrate. */ }
      }
      return { recorder: new MediaRecorder(stream, { mimeType }), mimeType };
    } catch {
      // Some Safari versions report a MIME type as supported but reject it at
      // construction time. Let the browser choose its native format.
    }
  }
  return {
    recorder: new MediaRecorder(stream),
    mimeType: ""
  };
};

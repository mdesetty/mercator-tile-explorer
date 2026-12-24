interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: {
        transcript: string;
      };
    };
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isSpeechSupported(): boolean {
  return getSpeechConstructor() !== null;
}

export interface VoiceSessionCallbacks {
  onStart?: () => void;
  onInterim?: (transcript: string) => void;
  onFinal: (transcript: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}

export function startVoiceRecognition(
  callbacks: VoiceSessionCallbacks,
): (() => void) | null {
  const Ctor = getSpeechConstructor();
  if (!Ctor) {
    callbacks.onError?.('Voice input requires a browser with Web Speech API support.');
    return null;
  }

  const recognition = new Ctor();
  recognition.lang = 'en-US';
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.continuous = false;

  let finalized = false;

  recognition.onstart = () => {
    callbacks.onStart?.();
  };

  recognition.onresult = (event) => {
    let interim = '';
    let finalText = '';
    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      const text = res[0]?.transcript || '';
      if (res.isFinal) {
        finalText += text;
      } else {
        interim += text;
      }
    }

    if (finalText.trim()) {
      finalized = true;
      callbacks.onFinal(finalText.trim());
    } else if (interim.trim()) {
      callbacks.onInterim?.(interim.trim());
    }
  };

  recognition.onerror = (event) => {
    if (event.error === 'no-speech') {
      callbacks.onError?.('No speech detected. Try saying a city or place name.');
    } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      callbacks.onError?.('Microphone permission was denied.');
    } else if (event.error !== 'aborted') {
      callbacks.onError?.(`Voice input error: ${event.error}`);
    }
  };

  recognition.onend = () => {
    callbacks.onEnd?.();
  };

  try {
    recognition.start();
  } catch (err) {
    callbacks.onError?.((err as Error).message || 'Could not start voice input.');
    return null;
  }

  return () => {
    if (!finalized) {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
    }
  };
}

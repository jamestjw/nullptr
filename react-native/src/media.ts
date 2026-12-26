export type MediaKey = 'volumeUp' | 'volumeDown' | 'mute';

export type MediaEvent = { type: 'mediaKey'; key: MediaKey };

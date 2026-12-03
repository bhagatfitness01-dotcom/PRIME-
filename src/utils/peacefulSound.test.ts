import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HAPTIC_PULSE_SPECS,
  PEACEFUL_AMBIENT_LAYERS,
  PEACEFUL_SIGNAL_NOTES,
  PEACEFUL_UNLOCK_NOTES,
  isPeacefulAmbienceActive,
  playHapticFeedback,
  playPeacefulSignalChime,
  primePeacefulAudio,
  startPeacefulAmbience,
} from './peacefulSound';

test('peaceful chime and ambient layers use gentle sine/triangle waves and low calming gain', () => {
  assert.ok(PEACEFUL_SIGNAL_NOTES.length >= 4);
  for (const note of PEACEFUL_SIGNAL_NOTES) {
    assert.ok(note.type === 'sine' || note.type === 'triangle');
    assert.ok(note.peakGain > 0 && note.peakGain <= 0.06);
    assert.ok(note.durationSeconds >= 0.8);
    assert.ok(note.frequencyHz >= 220 && note.frequencyHz <= 1200);
  }
  assert.ok(PEACEFUL_UNLOCK_NOTES.length >= 2);

  assert.ok(PEACEFUL_AMBIENT_LAYERS.length >= 3);
  for (const layer of PEACEFUL_AMBIENT_LAYERS) {
    assert.equal(layer.type, 'sine');
    assert.ok(layer.gain > 0 && layer.gain <= 0.02);
    assert.ok(layer.frequencyHz >= 100 && layer.frequencyHz <= 440);
  }
});

test('haptic feedback specs stay subtle, short, and low-frequency', () => {
  for (const kind of ['prediction', 'countdown'] as const) {
    const pulses = HAPTIC_PULSE_SPECS[kind];
    assert.ok(pulses.length >= 1);
    for (const p of pulses) {
      assert.ok(p.frequencyHz >= 35 && p.frequencyHz <= 100);
      assert.ok(p.endFrequencyHz >= 30 && p.endFrequencyHz <= p.frequencyHz);
      assert.ok(p.peakGain > 0 && p.peakGain <= 0.08);
      assert.ok(p.durationSeconds > 0 && p.durationSeconds <= 0.12);
    }
  }
});

test('audio helpers safely no-op outside browser environments', () => {
  assert.doesNotThrow(() => primePeacefulAudio());
  assert.equal(startPeacefulAmbience(), false);
  assert.equal(isPeacefulAmbienceActive(), false);
  assert.equal(playPeacefulSignalChime(), false);
  assert.equal(playHapticFeedback('prediction'), false);
  assert.equal(playHapticFeedback('countdown'), false);
});


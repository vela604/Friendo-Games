import test from 'node:test';
import assert from 'node:assert/strict';
import { play, isMuted, setMuted } from '../js/core/sound.js';

test('play never throws without Web Audio, and unknown sounds are ignored', () => {
  assert.doesNotThrow(() => play('tap'));
  assert.doesNotThrow(() => play('nope'));
});

test('mute can be switched on and off', () => {
  setMuted(true);
  assert.equal(isMuted(), true);
  setMuted(false);
  assert.equal(isMuted(), false);
});

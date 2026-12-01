// The verdict in every state a recording can leave it: node --test verdict.test.mjs

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessFrames, BLOCK_COLOURS, classifyColour, CONTROL_BOX, SCROLL_BOXES } from './verdict.mjs';

const STEP_COUNT = 4;
const FRAME_MS = 1000 / 60;

// A recording with one frame per change: before step 1, then per step the frame the translated box moves in, and the
// frames after it until every box shows the step. lagFor(box, step) is how many frames after the translated box a
// ScrollView shows the step (a negative lag shows it before).
function record(lagFor, steps = STEP_COUNT) {
    const frames = [];
    const blockOf = (step) => step % BLOCK_COLOURS.length;
    frames.push(Object.fromEntries([CONTROL_BOX, ...SCROLL_BOXES].map((box) => [box, blockOf(0)])));
    for (let step = 1; step <= steps; step += 1) {
        const lags = SCROLL_BOXES.map((box) => lagFor(box, step));
        const first = Math.min(0, ...lags);
        const last = Math.max(0, ...lags);
        for (let at = first; at <= last; at += 1) {
            const frame = { [CONTROL_BOX]: blockOf(at >= 0 ? step : step - 1) };
            SCROLL_BOXES.forEach((box, index) => {
                frame[box] = blockOf(at >= lags[index] ? step : step - 1);
            });
            frames.push(frame);
        }
    }
    return { frames, times: frames.map((_, index) => index * FRAME_MS) };
}

function assess(lagFor, steps) {
    const { frames, times } = record(lagFor, steps);
    return assessFrames(frames, STEP_COUNT, times);
}

test('every ScrollView a frame late: exit 1', () => {
    const result = assess(() => 1);
    assert.equal(result.exitCode, 1);
    assert.match(result.summary, /in 12 of 12 cases/);
    assert.match(result.lines[0], /"scrollTo, indicator hidden" \+1 frame \(16\.7 ms\)/);
});

test('fixed, every ScrollView in the translated box frame: exit 0', () => {
    const result = assess(() => 0);
    assert.equal(result.exitCode, 0);
    assert.match(result.summary, /^verdict 0: .*\(12 of 12 cases; frames after "translated" -> cases: \+0: 12\)/);
});

test('half fixed, the horizontal ScrollView still late: exit 1', () => {
    const result = assess((box) => (box === 'horizontal scrollTo' ? 1 : 0));
    assert.equal(result.exitCode, 1);
    assert.match(result.summary, /"scrollTo, indicator hidden" 0 of 4, "scrollTo, indicator shown" 0 of 4, "horizontal scrollTo" 4 of 4/);
});

test('late in one step only: exit 1', () => {
    const result = assess((box, step) => (box === SCROLL_BOXES[0] && step === 3 ? 1 : 0));
    assert.equal(result.exitCode, 1);
    assert.match(result.summary, /in 1 of 12 cases/);
});

test('the commit a frame after the commands, fixed: the ScrollViews lead, exit 0', () => {
    const result = assess(() => -1);
    assert.equal(result.exitCode, 0);
    assert.match(result.summary, /-1: 12/);
});

test('two frames late counts as late: exit 1', () => {
    const result = assess(() => 2);
    assert.equal(result.exitCode, 1);
    assert.match(result.summary, /\+2: 12/);
});

test('the recording ends before the last step: exit 2', () => {
    const result = assess(() => 1, STEP_COUNT - 1);
    assert.equal(result.exitCode, 2);
    assert.match(result.summary, /never shows "translated" at step 4's block/);
});

test('a ScrollView that never moves: exit 2', () => {
    const { frames, times } = record(() => 0);
    for (const frame of frames) {
        frame['scrollTo, indicator shown'] = 0;
    }
    const result = assessFrames(frames, STEP_COUNT, times);
    assert.equal(result.exitCode, 2);
    assert.match(result.summary, /never shows "scrollTo, indicator shown" at step 1's block/);
});

test('frames with no block colour are passed over', () => {
    const { frames, times } = record(() => 1);
    const noBlock = Object.fromEntries([CONTROL_BOX, ...SCROLL_BOXES].map((box) => [box, null]));
    frames.splice(1, 0, noBlock);
    times.push(times.length * FRAME_MS);
    const result = assessFrames(frames, STEP_COUNT, times);
    assert.equal(result.exitCode, 1);
    assert.match(result.summary, /in 12 of 12 cases/);
});

test('colours: each block colour, an encoder-shifted one, and white', () => {
    BLOCK_COLOURS.forEach((colour, index) => assert.equal(classifyColour(colour), index));
    assert.equal(classifyColour([240, 20, 12]), 0);
    assert.equal(classifyColour([255, 255, 255]), null);
    assert.equal(classifyColour([128, 128, 128]), null);
});

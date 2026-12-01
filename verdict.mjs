// The verdict over a recording's frames, with no I/O: which recorded frame first shows each step's block in each box,
// and how many frames each ScrollView's step drew after the translated box's.

export const BLOCK_COLOURS = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
    [255, 0, 255],
    [0, 255, 255],
];
export const CONTROL_BOX = 'translated';
export const SCROLL_BOXES = ['scrollTo, indicator hidden', 'scrollTo, indicator shown', 'horizontal scrollTo'];
// Farther than this from every block colour, a sample is no block: a frame mid-transition, a dialog, the launcher.
const MAX_COLOUR_DISTANCE = 100;

/** The block colour index of an [r, g, b] sample, or null. */
export function classifyColour(rgb) {
    let best = null;
    let bestDistance = Infinity;
    BLOCK_COLOURS.forEach((colour, index) => {
        const distance = Math.hypot(rgb[0] - colour[0], rgb[1] - colour[1], rgb[2] - colour[2]);
        if (distance < bestDistance) {
            bestDistance = distance;
            best = index;
        }
    });
    return bestDistance <= MAX_COLOUR_DISTANCE ? best : null;
}

/**
 * For one box, the index of the first frame showing step 1's block, then step 2's after it, and so on; null for a step
 * the recording never reaches.
 */
export function findStepFrames(colourIndices, stepCount) {
    const frames = Array(stepCount + 1).fill(null);
    let next = 1;
    colourIndices.forEach((colourIndex, frame) => {
        if (next <= stepCount && colourIndex === next % BLOCK_COLOURS.length) {
            frames[next] = frame;
            next += 1;
        }
    });
    return frames;
}

/**
 * frames: one object per recorded frame, mapping each box label to its block colour index or null.
 * Returns the exit code, a line per step and the summary line.
 */
export function assessFrames(frames, stepCount, frameTimesMs) {
    const boxes = [CONTROL_BOX, ...SCROLL_BOXES];
    const stepFrames = new Map(
        boxes.map((box) => [box, findStepFrames(frames.map((frame) => frame[box] ?? null), stepCount)]),
    );
    for (const box of boxes) {
        const missing = stepFrames.get(box).findIndex((frame, step) => step > 0 && frame === null);
        if (missing !== -1) {
            return {
                exitCode: 2,
                lines: [],
                summary: `verdict 2: the recording never shows "${box}" at step ${missing}'s block`,
            };
        }
    }
    const lines = [];
    const late = new Map(SCROLL_BOXES.map((box) => [box, 0]));
    const lagCounts = new Map();
    for (let step = 1; step <= stepCount; step += 1) {
        const controlFrame = stepFrames.get(CONTROL_BOX)[step];
        const parts = [`step ${step}: "${CONTROL_BOX}" at frame ${controlFrame}`];
        for (const box of SCROLL_BOXES) {
            const lag = stepFrames.get(box)[step] - controlFrame;
            lagCounts.set(lag, (lagCounts.get(lag) ?? 0) + 1);
            if (lag >= 1) {
                late.set(box, late.get(box) + 1);
            }
            const ms = (frameTimesMs[stepFrames.get(box)[step]] - frameTimesMs[controlFrame]).toFixed(1);
            parts.push(`"${box}" ${lag >= 0 ? '+' : ''}${lag} frame${Math.abs(lag) === 1 ? '' : 's'} (${ms} ms)`);
        }
        lines.push(parts.join(', '));
    }
    const lateTotal = [...late.values()].reduce((sum, count) => sum + count, 0);
    const caseCount = stepCount * SCROLL_BOXES.length;
    const byBox = SCROLL_BOXES.map((box) => `"${box}" ${late.get(box)} of ${stepCount}`).join(', ');
    const byLag = [...lagCounts.entries()]
        .sort(([a], [b]) => a - b)
        .map(([lag, count]) => `${lag >= 0 ? '+' : ''}${lag}: ${count}`)
        .join(', ');
    if (lateTotal > 0) {
        return {
            exitCode: 1,
            lines,
            summary:
                `verdict 1: a ScrollView drew its scrollTo offset in a later frame than "${CONTROL_BOX}" drew the ` +
                `same step in ${lateTotal} of ${caseCount} cases (${byBox}; frames after "${CONTROL_BOX}" -> cases: ` +
                `${byLag})`,
        };
    }
    return {
        exitCode: 0,
        lines,
        summary:
            `verdict 0: every ScrollView drew its scrollTo offset no later than "${CONTROL_BOX}" drew the same step ` +
            `(${caseCount} of ${caseCount} cases; frames after "${CONTROL_BOX}" -> cases: ${byLag})`,
    };
}

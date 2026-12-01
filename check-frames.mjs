// Reads a screen recording of the app's run and prints, step by step, which recorded frame first shows each box at the
// step's block, then the verdict: exit 1 while a ScrollView draws its scrollTo offset in a later frame than the
// translated box draws the same step, 0 once none does, 2 when the recording cannot tell.
//
// node check-frames.mjs <recording.mp4> <display width in pixels> <step count> "<label>=<left>,<top>,<right>,<bottom>"...
// Needs ffmpeg and ffprobe on PATH.

import { execFileSync } from 'node:child_process';
import { assessFrames, classifyColour } from './verdict.mjs';

const SAMPLE_RADIUS = 2;

function fail(message) {
    console.log(`verdict 2: ${message}`);
    process.exit(2);
}

function runTool(program, args, options = {}) {
    try {
        return execFileSync(program, args, { maxBuffer: 1 << 30, ...options });
    } catch (error) {
        return fail(`${program} ${args.join(' ')}: ${error.message.split('\n')[0]}`);
    }
}

function parseBox(argument) {
    const match = /^(.+)=(\d+),(\d+),(\d+),(\d+)$/.exec(argument);
    if (match === null) {
        return fail(`a box argument is not "<label>=<left>,<top>,<right>,<bottom>": ${argument}`);
    }
    const [left, top, right, bottom] = match.slice(2).map(Number);
    return { label: match[1], centreX: (left + right) / 2, centreY: (top + bottom) / 2 };
}

function main() {
    const [recording, displayWidthArgument, stepCountArgument, ...boxArguments] = process.argv.slice(2);
    const displayWidth = Number(displayWidthArgument);
    const stepCount = Number(stepCountArgument);
    if (recording === undefined || !(displayWidth > 0) || !(stepCount > 0) || boxArguments.length === 0) {
        fail('usage: node check-frames.mjs <recording.mp4> <display width> <step count> "<label>=<l>,<t>,<r>,<b>"...');
    }
    const boxes = boxArguments.map(parseBox);

    const probe = JSON.parse(
        runTool('ffprobe', [
            '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:frame=pts_time',
            '-of', 'json', recording,
        ]).toString(),
    );
    const { width, height } = probe.streams[0];
    const frameTimesMs = probe.frames.map((frame) => Number(frame.pts_time) * 1000);
    const scaledWidth = Math.floor(width / 4) * 2;
    const scaledHeight = Math.floor(height / 4) * 2;
    const raw = runTool('ffmpeg', [
        '-v', 'error', '-i', recording, '-fps_mode', 'passthrough', '-enc_time_base', 'demux', '-vf', `scale=${scaledWidth}:${scaledHeight}`,
        '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
    ]);
    const frameBytes = scaledWidth * scaledHeight * 3;
    const frameCount = raw.length / frameBytes;
    if (!Number.isInteger(frameCount) || frameCount !== frameTimesMs.length) {
        fail(`ffmpeg decoded ${raw.length} bytes, not the ${frameTimesMs.length} frames ffprobe lists`);
    }
    console.log(`recording: ${width}x${height}, ${frameCount} frames over ${(frameTimesMs.at(-1) - frameTimesMs[0]).toFixed(0)} ms`);

    const scale = scaledWidth / displayWidth;
    const frames = [];
    for (let frame = 0; frame < frameCount; frame += 1) {
        const colours = {};
        for (const box of boxes) {
            const x = Math.round(box.centreX * scale);
            const y = Math.round(box.centreY * scale);
            const sum = [0, 0, 0];
            let count = 0;
            for (let dy = -SAMPLE_RADIUS; dy <= SAMPLE_RADIUS; dy += 1) {
                for (let dx = -SAMPLE_RADIUS; dx <= SAMPLE_RADIUS; dx += 1) {
                    const offset = frame * frameBytes + ((y + dy) * scaledWidth + (x + dx)) * 3;
                    sum[0] += raw[offset];
                    sum[1] += raw[offset + 1];
                    sum[2] += raw[offset + 2];
                    count += 1;
                }
            }
            colours[box.label] = classifyColour(sum.map((value) => value / count));
        }
        frames.push(colours);
    }

    const { exitCode, lines, summary } = assessFrames(frames, stepCount, frameTimesMs);
    for (const line of lines) {
        console.log(line);
    }
    console.log(summary);
    process.exit(exitCode);
}

main();

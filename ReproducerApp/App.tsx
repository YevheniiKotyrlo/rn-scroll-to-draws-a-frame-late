/**
 * Four 150x150 boxes, each a column (or a row) of solid blocks the size of the box, block N in
 * BLOCK_COLOURS[N % 6]. One step moves all four to the next block:
 *
 * - "scrollTo, indicator hidden": a ScrollView, through `scrollTo({ y, animated: false })`;
 * - "scrollTo, indicator shown": the same with its vertical indicator shown;
 * - "horizontal scrollTo": a horizontal ScrollView, through `scrollTo({ x, animated: false })`;
 * - "translated": a clipped View whose column moves by a `transform` set in the step's commit.
 *
 * Each step calls the three `scrollTo` commands before it sets the state the translated box renders
 * from. "Start" runs STEP_COUNT steps STEP_INTERVAL_MS apart.
 *
 * @format
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';

const STEP_COUNT = 12;
const STEP_INTERVAL_MS = 500;
const BOX_SIZE = 150;
const BLOCK_COLOURS = [
  '#ff0000',
  '#00ff00',
  '#0000ff',
  '#ffff00',
  '#ff00ff',
  '#00ffff',
] as const;
const BLOCK_INDICES = Array.from({ length: STEP_COUNT + 1 }, (_, i) => i);

function blockColour(index: number): string {
  return BLOCK_COLOURS[index % BLOCK_COLOURS.length];
}

function Blocks() {
  return BLOCK_INDICES.map(index => (
    <View
      key={index}
      style={[styles.block, { backgroundColor: blockColour(index) }]}
    />
  ));
}

function Box({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <View style={styles.cell}>
      <View accessibilityLabel={label} collapsable={false} style={styles.box}>
        {children}
      </View>
      <Text style={styles.caption}>{label}</Text>
    </View>
  );
}

function App() {
  const [step, setStep] = useState(0);
  const [running, setRunning] = useState(false);
  const hiddenIndicator = useRef<ScrollViewInstance>(null);
  const shownIndicator = useRef<ScrollViewInstance>(null);
  const horizontal = useRef<ScrollViewInstance>(null);
  const nextStep = useRef(1);

  const runStep = useCallback(() => {
    const current = nextStep.current;
    const offset = current * BOX_SIZE;
    hiddenIndicator.current?.scrollTo({ y: offset, animated: false });
    shownIndicator.current?.scrollTo({ y: offset, animated: false });
    horizontal.current?.scrollTo({ x: offset, animated: false });
    setStep(current);
    console.log(
      `step ${current}: scrollTo ${offset} on the three ScrollViews, translateY -${offset} on the translated box, block colour ${blockColour(
        current,
      )}`,
    );
    nextStep.current = current + 1;
    return current;
  }, []);

  useEffect(() => {
    if (!running) {
      return undefined;
    }
    const interval = setInterval(() => {
      if (runStep() === STEP_COUNT) {
        clearInterval(interval);
        setRunning(false);
        console.log(`done: ${STEP_COUNT} steps`);
      }
    }, STEP_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [running, runStep]);

  return (
    <View style={styles.screen}>
      <View style={styles.row}>
        <Box label="translated">
          <View style={{ transform: [{ translateY: -step * BOX_SIZE }] }}>
            <Blocks />
          </View>
        </Box>
        <Box label="scrollTo, indicator hidden">
          <ScrollView
            ref={hiddenIndicator}
            showsVerticalScrollIndicator={false}
          >
            <Blocks />
          </ScrollView>
        </Box>
      </View>
      <View style={styles.row}>
        <Box label="scrollTo, indicator shown">
          <ScrollView ref={shownIndicator} showsVerticalScrollIndicator>
            <Blocks />
          </ScrollView>
        </Box>
        <Box label="horizontal scrollTo">
          <ScrollView
            ref={horizontal}
            horizontal
            showsHorizontalScrollIndicator={false}
          >
            <View style={styles.horizontalContent}>
              <Blocks />
            </View>
          </ScrollView>
        </Box>
      </View>
      <Pressable
        accessibilityLabel="start"
        accessibilityRole="button"
        disabled={running || step > 0}
        onPress={() => setRunning(true)}
        style={styles.start}
      >
        <Text style={styles.startText}>
          {step === 0 ? 'Start' : `step ${step} of ${STEP_COUNT}`}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  row: {
    flexDirection: 'row',
  },
  cell: {
    alignItems: 'center',
    margin: 12,
  },
  box: {
    width: BOX_SIZE,
    height: BOX_SIZE,
    overflow: 'hidden',
  },
  block: {
    width: BOX_SIZE,
    height: BOX_SIZE,
  },
  horizontalContent: {
    flexDirection: 'row',
  },
  caption: {
    color: '#000000',
    fontSize: 12,
    marginTop: 4,
  },
  start: {
    marginTop: 24,
    paddingHorizontal: 32,
    paddingVertical: 12,
    backgroundColor: '#333333',
  },
  startText: {
    color: '#ffffff',
    fontSize: 16,
  },
});

export default App;

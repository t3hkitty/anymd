import React, { useEffect, useState } from 'react';
import type { PickedVaultFile } from '../utils/localFilePicker';
import {
  BUILTIN_CARPET_QUESTIONS,
  DEPTH_DIALS,
  answerCarpetQuestion,
  createCarpetWizardState,
  getCurrentQuestion,
  parkCarpetQuestionAsPlaceholder,
  parseWorldQaYaml,
  requestOllamaFollowUp,
  rerollCarpetQuestion,
  skipCarpetQuestion,
  type CarpetDeck,
  type CarpetDepthDial,
  type CarpetWizardState,
} from './flyingCarpetEngine';

export interface FlyingCarpetQaPanelProps {
  files: PickedVaultFile[];
  onFilesChange: (nextFiles: PickedVaultFile[]) => void;
  defaultWorldToken?: string;
}

const DEFAULT_DECK: CarpetDeck = {
  version: 1,
  title: 'Flying Carpet Worldbuilding Q&A',
  depth_dials: { ...DEPTH_DIALS },
  questions: BUILTIN_CARPET_QUESTIONS,
};

/**
 * Optional Lazy-Loaded Collapsible Flying Carpet Worldbuilding Q&A Wizard.
 * Backed by static `public/data/world-qa.yaml`, binding answers to `+tokens`,
 * `entities.yaml`, and `world-bible/{world_token}.md`. Ollama is strictly opt-in.
 */
export const FlyingCarpetQaPanel: React.FC<FlyingCarpetQaPanelProps> = ({
  files,
  onFilesChange,
  defaultWorldToken = 'primary-world',
}) => {
  const [deck, setDeck] = useState<CarpetDeck>(DEFAULT_DECK);
  const [collapsed, setCollapsed] = useState(false);
  const [dial, setDial] = useState<CarpetDepthDial>('quick_vibe');
  const [state, setState] = useState<CarpetWizardState>(() =>
    createCarpetWizardState(DEFAULT_DECK, 'quick_vibe')
  );
  const [worldToken, setWorldToken] = useState(defaultWorldToken);
  const [entityAlias, setEntityAlias] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [ollamaEnabled, setOllamaEnabled] = useState(false);
  const [ollamaHint, setOllamaHint] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('./data/world-qa.yaml')
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('missing'))))
      .then((text) => {
        if (!active) return;
        const parsed = parseWorldQaYaml(text);
        setDeck(parsed);
        setState(createCarpetWizardState(parsed, dial));
      })
      .catch(() => {
        // Keep built-in fallback deck when offline
      });
    return () => {
      active = false;
    };
  }, []);

  const current = getCurrentQuestion(deck, state);

  const handleSelectDial = (nextDial: CarpetDepthDial) => {
    setDial(nextDial);
    setState(createCarpetWizardState(deck, nextDial));
    setStatusMsg(`Restarted deck at ${nextDial} (${deck.depth_dials[nextDial]})`);
  };

  const handleAnswer = async () => {
    if (!current || !answerText.trim()) return;
    const res = answerCarpetQuestion(deck, state, files, answerText, {
      worldToken,
      entityAlias,
    });
    onFilesChange(res.nextFiles);
    setState(res.nextState);
    setStatusMsg(
      `✨ Bound answer to ${res.worldBiblePath}${res.extractedTokens.length ? ` (+${res.extractedTokens.join(', +')})` : ''}`
    );
    const savedAnswer = answerText;
    setAnswerText('');

    if (ollamaEnabled) {
      const ai = await requestOllamaFollowUp(current.prompt, savedAnswer, {
        enabled: true,
        baseUrl: 'http://localhost:11434',
      });
      setOllamaHint(ai.ok ? ai.followUp : ai.error || null);
    } else {
      setOllamaHint(null);
    }
  };

  const handleSkip = () => {
    setState((prev) => skipCarpetQuestion(deck, prev));
    setStatusMsg('Skipped question');
  };

  const handleReroll = () => {
    setState((prev) => rerollCarpetQuestion(deck, prev));
    setStatusMsg('Rerolled prompt');
  };

  const handlePark = () => {
    const res = parkCarpetQuestionAsPlaceholder(deck, state, files, { worldToken });
    onFilesChange(res.nextFiles);
    setState(res.nextState);
    setStatusMsg(`🌸 Parked ${res.placeholderToken} into ${res.targetPath}`);
  };

  return (
    <section
      aria-label="Flying Carpet Worldbuilding Q&A"
      className="rounded-none border-2 border-black bg-[#1E1E2E] p-2 text-[#E6E6FA] shadow-[4px_4px_0px_#000] space-y-2 font-mono text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-black bg-[#2E1A47] p-2">
        <span className="font-bold uppercase text-[#FFFBEB]">
          🌸 Flying Carpet Q&amp;A — {deck.title}
        </span>
        <div className="flex items-center gap-1">
          <span className="border border-black bg-[#1E1E2E] px-1.5 py-0.5 text-[10px]">
            {state.answeredCount}/{state.maxQuestions < 0 ? '∞' : state.maxQuestions}
          </span>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-none border-2 border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black"
          >
            {collapsed ? 'Expand' : 'Collapse'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="flex flex-wrap items-center gap-2 border-2 border-black bg-[#1E1E2E] p-2 text-[11px]">
            {(['quick_vibe', 'deep_dive', 'endless_carpet'] as CarpetDepthDial[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleSelectDial(d)}
                className={`rounded-none border-2 border-black px-2 py-1 font-bold ${
                  dial === d ? 'bg-[#FFFBEB] text-black' : 'bg-[#2E1A47] text-[#E6E6FA]'
                }`}
              >
                {d} ({deck.depth_dials[d]})
              </button>
            ))}
            <input
              type="text"
              aria-label="World token"
              value={worldToken}
              onChange={(e) => setWorldToken(e.target.value)}
              placeholder="world_token"
              className="w-36 rounded-none border border-black bg-[#2E1A47] px-2 py-1"
            />
            <input
              type="text"
              aria-label="Bind to entity alias"
              value={entityAlias}
              onChange={(e) => setEntityAlias(e.target.value)}
              placeholder="@alias (optional)"
              className="w-36 rounded-none border border-black bg-[#2E1A47] px-2 py-1"
            />
            <label className="ml-auto inline-flex items-center gap-1 text-[10px]">
              <input
                type="checkbox"
                checked={ollamaEnabled}
                onChange={(e) => setOllamaEnabled(e.target.checked)}
              />
              Opt-in Ollama (localhost:11434)
            </label>
          </div>

          {statusMsg && (
            <div role="status" className="border border-black bg-[#2E1A47] px-2 py-1 text-[11px] text-[#FFFBEB]">
              {statusMsg}
            </div>
          )}

          {ollamaHint && (
            <div className="border border-black bg-[#1E1E2E] px-2 py-1 text-[11px] text-[#E6E6FA]">
              Local Ollama follow-up: {ollamaHint}
            </div>
          )}

          {state.done || !current ? (
            <div className="border-2 border-black bg-[#2E1A47] p-3 space-y-2">
              <div className="font-bold text-[#FFFBEB]">
                ✨ Session complete ({state.answeredCount} answered, {state.parkedPrompts.length} parked).
              </div>
              <button
                type="button"
                onClick={() => handleSelectDial(dial)}
                className="rounded-none border-2 border-black bg-[#FFFBEB] px-3 py-1 font-bold text-black"
              >
                Fly Again
              </button>
            </div>
          ) : (
            <div className="border-2 border-black bg-[#2E1A47] p-3 space-y-2">
              <div className="flex items-center justify-between text-[10px] text-[#FFFBEB]">
                <span>[{current.category}] #{current.id}</span>
                <span>token_hint: +{current.token_hint}</span>
              </div>
              <div className="text-sm font-bold text-[#FFFBEB]">{current.prompt}</div>
              <textarea
                rows={3}
                aria-label="Flying Carpet answer"
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder="Write a quick answer (use +tokens to auto-bind entities)..."
                className="w-full rounded-none border-2 border-black bg-[#1E1E2E] p-2 text-xs text-[#E6E6FA]"
              />
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleAnswer()}
                  className="rounded-none border-2 border-black bg-[#FFFBEB] px-3 py-1 font-bold text-black shadow-[2px_2px_0px_#000]"
                >
                  Answer &amp; Bind
                </button>
                <button
                  type="button"
                  onClick={handleSkip}
                  className="rounded-none border border-black bg-[#1E1E2E] px-2.5 py-1"
                >
                  Skip
                </button>
                <button
                  type="button"
                  onClick={handleReroll}
                  className="rounded-none border border-black bg-[#1E1E2E] px-2.5 py-1"
                >
                  Reroll
                </button>
                <button
                  type="button"
                  onClick={handlePark}
                  className="rounded-none border border-black bg-[#E6E6FA] px-2.5 py-1 font-bold text-black"
                >
                  Park as {'{[TODO]}'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default FlyingCarpetQaPanel;

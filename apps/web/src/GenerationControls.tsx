import type { Candidate, GenerationRequest, GenerationResult } from '../../../packages/contracts';
import type { generationCapabilities } from '../../../packages/core/capabilities';

export type Modes = ReturnType<typeof generationCapabilities>;
export type Settings = Pick<GenerationRequest, 'intensity' | 'series'> & {
  noveltyMode: 'blend' | 'canonical';
};

export const defaultSettings: Settings = { intensity: 2, series: 'all', noveltyMode: 'blend' };

type Controls = {
  settings: Settings;
  change: (patch: Partial<Settings>) => void;
};

const intensities = [
  { value: 1, label: '控えめ', hint: '人称や語尾など、言い回しを少し変えます。' },
  { value: 2, label: '標準', hint: '「怒りが有頂天」などの表現も使います。' },
  { value: 3, label: '濃いめ', hint: '「しかし」など、文のつなぎ方も変えます。' },
];

export function Intensity({ settings, change }: Controls) {
  return <div className="intensity">
    <div role="group" aria-label="濃さ" className="mode-tabs">
      {intensities.map(({ value, label }) =>
        <button key={value} aria-pressed={settings.intensity === value}
          onClick={() => settings.intensity !== value && change({ intensity: value })}>{label}</button>)}
    </div>
    <p className="note">{intensities.find(item => item.value === settings.intensity)?.hint}</p>
  </div>;
}

export function OptionsPanel({ settings, change, series, modes }: Controls & {
  series: { id: Settings['series']; label: string }[];
  modes?: Modes;
}) {
  return <div className="settings">
    <label>新規性<select value={settings.noveltyMode}
      onChange={e => change({ noveltyMode: e.target.value as Settings['noveltyMode'] })}>
      <option value="blend" disabled={!modes?.generationModes.blend}>登録構文・語句の応用</option>
      <option value="canonical" disabled={!modes?.generationModes.canonical}>既知表現も許可</option>
    </select></label>
    <label>系列<select value={settings.series}
      onChange={e => change({ series: e.target.value as Settings['series'] })}>
      {series.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select></label>
  </div>;
}

export function changeLabel({ plan }: Candidate) {
  if (plan.construction) return '登録構文';
  const edits = plan.rewrite?.edits ?? [];
  if (edits.length && edits.every(e => e.ruleId.startsWith('punctuation-'))) return '句読点・改行のみ';
  if (edits.length && edits.every(e => /^(?:narrator|ending|punctuation)-/u.test(e.ruleId))) return '人称・語尾';
  return '本文の言い換え';
}

const shortfallNotes: Record<string, string> = {
  dictionary_needs_review: '追加辞書を空にして、もう一度お試しください。辞書を使った案は「要確認の候補」にあります。',
  dictionary_rejected: '追加辞書を使うと、指している人物や文の意味が変わるため、候補から外しました。',
  unsupported_relation: '今の「系列」と「濃さ」では、この原文に使える言い回しがログに見つかりませんでした。',
};

export function ShortfallNote({ result }: { result: GenerationResult }) {
  if (!result.shortfallReason) return null;
  if (result.candidates.length) return <p className="note">条件に合う案から、似た表現が重ならないように選びました。</p>;
  return <div className="notice" role="status">
    条件に合う案がないため、原文をそのまま表示します。
    <small>{shortfallNotes[result.shortfallReason] ?? '使える言い回しや、原文との照合を通った案が足りませんでした。'}</small>
  </div>;
}

export function AnnotatedText({ candidate }: { candidate: Candidate }) {
  const chars = [...candidate.text];
  const labels = { source_fact: '原文', paraphrase: '原文に基づく表現', direct_quote: '引用', rhetoric: '追加表現', unresolved_copy: '未確認' };
  return <p className="annotated">{candidate.spans.map(({ origin, span }, index) =>
    <mark className={origin === 'source_fact' ? 'fact' : origin === 'direct_quote' ? 'quotation' : origin}
      key={index} title={labels[origin]}>{chars.slice(span.start, span.end).join('')}</mark>)}</p>;
}

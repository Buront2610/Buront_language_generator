import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Candidate, DocumentIR, GenerationRequest, GenerationResult } from '../../../packages/contracts';
import './style.css';
import knight from './knight.webp?inline';
import { examples, ExampleThread } from './Examples';
import {
  type Settings, type Modes, defaultSettings, Intensity, OptionsPanel,
  changeLabel, ShortfallNote, AnnotatedText,
} from './GenerationControls';
import { ReviewPanel, ComparisonPair, choiceLabels } from './ReviewPanel';
import { reviewChoices } from '../../../packages/evaluation/review-types';

type Feedback = { area: 'candidate' | 'comparison' | 'footer'; text: string };
type Comparison = { comparisonId: string; source: string; left: string; right: string };
type Status = {
  ready: boolean;
  startupError: boolean;
  series: { id: Settings['series']; label: string }[];
  capabilities: Modes & { learnedStyle: boolean; learnedQuoteability: boolean };
};

const states: Record<string, string> = { queued: '順番を待っています', analyzing: '原文を解析しています', planning: '語り方を組み立てています', generating: '候補を生成しています', validating: '原文との対応を検査しています', evaluating: '新規性を比較しています', cancel_requested: '中止しています', completed: '生成しました', cancelled: '取り消しました', failed: '生成できませんでした' };
const noveltyLabels = { known_quote: '既知句', adaptation: '応用', candidate_novel: '表現上の新作候補', undetermined: '新規性未確認' };
const errors: Record<string, string> = {
  unsupported_generation_mode: 'この設定では変換できません。「変換の設定」を確認してからもう一度お試しください。',
  SESSION_REQUIRED: 'セッションが切れました。原文を手元にコピーしてから画面を再読み込みしてください。',
  QUEUE_FULL: 'ほかの変換が終わるまで少し待ってから、もう一度お試しください。',
  CAPABILITY_UNAVAILABLE: '解析器が使えません。サーバーの起動状態を確認してください。',
  DEADLINE_EXCEEDED: '変換に時間がかかりすぎました。原文を短くしてもう一度お試しください。',
  LOCK_CONFLICT: '固定した部分と生成条件が合いません。固定を外して再生成できます。',
  ANALYSIS_EXPIRED_OR_ASSET_CHANGED: '前の解析結果を使えません。原文からもう一度生成してください。',
  JOB_NOT_FOUND: '前の生成結果が見つかりません。原文からもう一度生成してください。',
  REVIEW_BATCH_CHANGED: '比較セットが更新されました。画面を再読み込みしてください。',
};

function errorText(error: unknown) {
  return error instanceof Error ? error.message : '処理を続けられませんでした。';
}

function spanLabel(spans: DocumentIR['adoptedSpans']) {
  return spans.map(({ start, end }) => start + 1 === end ? `${end}字目` : `${start + 1}〜${end}字目`).join('、') || 'なし';
}

function App() {
  const [view, setView] = useState(location.hash === '#review' ? 'review' : 'generator');
  const [source, setSource] = useState(''), [settings, setSettings] = useState<Settings>(defaultSettings), [dictionary, setDictionary] = useState('');
  const [status, setStatus] = useState<Status | null>(null), [message, setMessage] = useState('解析器を準備しています…'), [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GenerationResult | null>(null), [selectedId, setSelectedId] = useState<string | null>(null), [jobId, setJobId] = useState<string | null>(null);
  const [saveInput, setSaveInput] = useState(false), [legacyStorage, setLegacyStorage] = useState(false);
  const [locks, setLocks] = useState<string[]>([]), [operator, setOperator] = useState(''), [comparison, setComparison] = useState<Comparison | null>(null), [dimension, setDimension] = useState('S'), [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [problem, setProblem] = useState('');
  const problemArea = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (problem) problemArea.current?.scrollIntoView({ block: 'nearest' });
  }, [problem]);
  const comparisonArea = useRef<HTMLElement>(null);
  useEffect(() => {
    if (comparison) comparisonArea.current?.scrollIntoView({ block: 'start' });
  }, [comparison]);
  const [annotator, setAnnotator] = useState('local-reviewer');
  const token = useRef(''), revision = useRef(0), active = useRef<{ revision: number; jobId?: string } | null>(null), textarea = useRef<HTMLTextAreaElement>(null);
  const results = useRef<HTMLElement>(null);
  const guide = useRef<HTMLDialogElement>(null);
  const [optionsOpen, setOptionsOpen] = useState(() => window.matchMedia('(min-width: 801px)').matches);
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 801px)');
    const resize = () => setOptionsOpen(wide.matches);
    wide.addEventListener('change', resize);
    return () => wide.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    if (result && view === 'generator' && window.matchMedia('(max-width: 800px)').matches) {
      results.current?.scrollIntoView({ block: 'start' });
    }
  }, [result, view]);
  const selected = result?.candidates.find(candidate => candidate.id === selectedId);
  async function api(url: string, options: RequestInit = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.current}`, ...options.headers },
    }).catch(() => { throw new Error('サーバーに接続できません。起動しているか確認してください。'); });
    const data = await response.json();
    if (!response.ok) throw new Error(errors[data.error] ?? `${response.status}: ${data.error}`);
    return data;
  }
  useEffect(() => {
    let disposed = false, timer: ReturnType<typeof setTimeout>;
    setLegacyStorage(Object.keys(localStorage).some(key => /buront|bront/i.test(key) && key !== 'buront-v1-input' && key !== 'buront-v1-save'));
    const enabled = localStorage.getItem('buront-v1-save') === 'true';
    setSaveInput(enabled);
    if (enabled) setSource(localStorage.getItem('buront-v1-input') || '');
    async function connect() {
      try {
        const session = await api('/api/v1/session', { method: 'POST', headers: { 'X-Buront-Client': '1' }, body: '{}' });
        if (disposed) return;
        token.current = session.token;
        await poll();
      } catch (error) {
        if (!disposed) setProblem(errorText(error));
      }
    }
    async function poll() {
      try {
        const data: Status = await api('/api/v1/status');
        if (disposed) return;
        setStatus(data);
        if (data.startupError) setProblem('解析器を起動できません。npm run diagnose で環境を確認してください。');
        else if (data.ready) setMessage('');
        else timer = setTimeout(poll, 1000);
      } catch (error) {
        if (!disposed) setProblem(errorText(error));
      }
    }
    void connect();
    return () => { disposed = true; clearTimeout(timer); };
  }, []);
  function invalidate() {
    if (status?.ready) {
      setProblem('');
      setMessage('');
    }
    setFeedback(null);
    revision.current++; const previous = active.current; active.current = null;
    if (previous?.jobId) void api(`/api/v1/generations/${previous.jobId}`, { method: 'DELETE' }).catch(() => {});
    setBusy(false); setResult(null); setSelectedId(null); setJobId(null); setComparison(null); setLocks([]); setOperator(''); setReason('');
  }
  function changeSource(value: string) { invalidate(); setSource(value); if (saveInput) localStorage.setItem('buront-v1-input', value); }
  function settingsChanged(patch: Partial<Settings>) {
    invalidate();
    setSettings(previous => ({ ...previous, ...patch }));
  }
  function useExample(value: string) {
    changeSource(value);
    setSettings(defaultSettings);
  }
  const length = [...source].length;
  const modes = status?.capabilities;
  const supported = modes?.tasks.rewrite && modes.contextModes.faithful && modes.generationModes[settings.noveltyMode];
  const canSubmit = status?.ready && supported && !!source.trim() && length <= 5000;

  async function submit(partial = false) {
    if (active.current || !canSubmit) return;
    setProblem('');
    setFeedback(null);
    const current: { revision: number; jobId?: string } = { revision: revision.current };
    active.current = current;
    setBusy(true);
    setMessage('変換を始めています…');
    const currentResult = result, currentSelected = selected;
    try {
      const rules = dictionary.split('\n').filter(line => line.trim()).map((line, i) => {
        const index = line.indexOf('=');
        if (index <= 0) throw new Error('追加辞書は「元の語=置き換える語」で指定してください。');
        const from = line.slice(0, index), to = line.slice(index + 1);
        if ([...from].length > 128 || [...to].length > 128) throw new Error('追加辞書の語はそれぞれ128字以内にしてください。');
        return { id: `rule-${i}`, from, to, priority: 0 };
      });
      if (rules.length > 100) throw new Error('追加辞書に入れられるのは100件までです。');
      const request: GenerationRequest = {
        ...settings, task: 'rewrite', contextMode: 'faithful', backend: 'structured', source,
        customRules: rules, clientRevision: current.revision, seed: crypto.randomUUID(),
      };
      const body = partial && currentResult && currentSelected ? {
        analysisId: currentResult.analysisId, candidateId: currentSelected.id, lockedNodeIds: locks,
        seed: request.seed, ...(operator ? { operator } : {}), clientRevision: current.revision,
      } : request;
      const accepted = await api(partial ? '/api/v1/regenerations' : '/api/v1/generations', {
        method: 'POST', body: JSON.stringify(body),
      });
      current.jobId = accepted.jobId;
      if (active.current !== current || revision.current !== current.revision) {
        await api(`/api/v1/generations/${accepted.jobId}`, { method: 'DELETE' });
        return;
      }
      while (active.current === current && revision.current === current.revision) {
        const job = await api(`/api/v1/generations/${accepted.jobId}`);
        if (active.current !== current || revision.current !== current.revision) return;
        if (job.state === 'completed') {
          setMessage(job.result.candidates.length ? states.completed : '');
          setJobId(accepted.jobId);
          setResult(job.result);
          setSelectedId(job.result.selectedCandidateId);
          setComparison(null);
          setLocks([]);
          setOperator('');
          setReason('');
          void api('/api/v1/status').then(setStatus).catch(() => {});
          break;
        }
        if (job.state === 'failed') throw new Error(errors[job.error] ?? job.error ?? '生成できませんでした。');
        setMessage(states[job.state] || job.state);
        if (job.state === 'cancelled') break;
        await new Promise(resolve => setTimeout(resolve, 200));
      }
    } catch (error) {
      if (active.current === current) {
        setProblem(errorText(error));
        setMessage(currentResult ? '前回の結果を表示しています。' : '');
      }
    } finally {
      if (active.current === current) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  function download(name: string, data: unknown) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function act(action: () => Promise<unknown>, success: string, area: Feedback['area'] = 'candidate') {
    const start = revision.current;
    try {
      await action();
      if (start === revision.current) setFeedback({ area, text: success });
    } catch (error) {
      if (start === revision.current) setFeedback({ area, text: errorText(error) });
    }
  }

  async function compare() {
    const start = revision.current;
    setFeedback(null);
    try {
      const data: Comparison = await api('/api/v1/comparisons', { method: 'POST', body: JSON.stringify({ jobId }) });
      if (start === revision.current) setComparison(data);
    } catch (error) {
      if (start === revision.current) setFeedback({ area: 'candidate', text: errorText(error) });
    }
  }

  const showExample = !result && !busy;

  return <main>
    <header>
      <div className="masthead">
        <h1>ブロント語生成器</h1>
        <img src={knight} alt="" width="960" height="320" />
      </div>
      <div className="board-bar">
        <nav aria-label="作業を選択">
          <button aria-pressed={view === 'generator'} onClick={() => {
            setView('generator');
            history.replaceState(null, '', '#generator');
          }}>生成する</button>
          <button disabled={!status} aria-pressed={view === 'review'} onClick={() => {
            setView('review');
            history.replaceState(null, '', '#review');
          }}>人間チェック</button>
          <button onClick={() => guide.current?.showModal()}>使い方</button>
        </nav>
        <div className="status">
          {status?.ready ? 'ローカルで稼働中' : problem ? '起動失敗' : '準備中'}
          <span>本文の外部送信なし</span>
        </div>
      </div>
      <dialog ref={guide} aria-labelledby="guide-title">
        <h2 id="guide-title">使い方</h2>
        <p>原文を入力するか、例文の「喫茶店」などを選んでください。例文を選ぶと原文と変換の設定が入れ替わります。</p>
        <dl>
          <dt>濃さを選ぶ</dt>
          <dd>迷ったら「標準」でどうぞ。事実と話の順番はそのままに、ログにある言い回しを使って全文を変換します。一句の創作や、原文にない出来事の追加には対応していません。</dd>
          <dt>どこが変わったかを見る</dt>
          <dd>変換結果は最大三案です。気になる案を選び、「原文との対応・検査」を開くと、書き換えた場所を色で確認できます。</dd>
        </dl>
        <p>候補を選ぶと、本文をコピーしたり、言い回しの出典を読んだりできます。実際の掲示板には投稿しません。</p>
        <form method="dialog"><button>閉じる</button></form>
      </dialog>
    </header>

    {view === 'review' ? status ? <ReviewPanel api={api} /> : <p role="status">{problem || message}</p> : <>
    <div className="workspace">
    <section className="editor" aria-labelledby="input-title">
      <div className="section-top">
        <h2 id="input-title">原文</h2>
        <div className="input-tools">
          <span id="length" className={length > 5000 ? 'error' : ''}>{length.toLocaleString('ja-JP')} / 5,000 字</span>
          <button className="text-button" disabled={!source} onClick={() => {
            changeSource('');
            localStorage.removeItem('buront-v1-input');
            textarea.current?.focus();
          }}>消去</button>
        </div>
      </div>
      <Intensity settings={settings} change={settingsChanged} />
      <label className="sr-only" htmlFor="source">変換する原文</label>
      <textarea id="source" ref={textarea} rows={5} value={source}
        aria-describedby="length" aria-invalid={length > 5000}
        placeholder="ここに文章を入力してください"
        onChange={event => changeSource(event.target.value)}
        onKeyDown={event => {
          if (!event.nativeEvent.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault();
            void submit();
          }
        }} />
      {length > 5000 && <p className="error" role="alert">原文を5,000字以内にしてください。</p>}
      <div className="examples" role="group" aria-label="例文">
        <span>例文</span>
        {examples.map(example =>
          <button key={example.label} className="text-button" aria-label={example.label + 'の例'}
            onClick={() => useExample(example.source)}>
            {example.label}
          </button>)}
      </div>
      <div className="actions">
        <button className="primary" disabled={busy || !canSubmit}
          onClick={() => void submit()}>
          {busy ? '変換中…' : 'ブロント語に変換'}
        </button>
        {busy ? <button onClick={() => { invalidate(); setMessage('生成を中止しました。'); }}>中止</button>
          : <kbd>Ctrl + Enter</kbd>}
      </div>
      {status?.ready && !supported && <p className="notice" role="status">{errors.unsupported_generation_mode}</p>}
      {problem && <p className="notice error" role="alert" ref={problemArea}>{problem}</p>}
      <details className="options-panel" open={optionsOpen} onToggle={event => setOptionsOpen(event.currentTarget.open)}>
        <summary>変換の設定</summary>
        <OptionsPanel modes={modes} settings={settings} series={status?.series ?? [{ id: 'all', label: '全系列' }]} change={settingsChanged} />
        <details className="dictionary">
          <summary>追加辞書</summary>
          <p className="note">現在、追加辞書の置き換えは本文に反映されません。入力した場合は結果に「要確認」と表示します。</p>
          <label className="sr-only" htmlFor="dictionary">追加辞書</label>
          <textarea id="dictionary" value={dictionary} rows={3}
            onChange={event => { invalidate(); setDictionary(event.target.value); }} placeholder="寒さ=冷え込み" />
        </details>
      </details>
      <label className="check">
        <input type="checkbox" checked={saveInput} onChange={event => {
          const enabled = event.target.checked;
          setSaveInput(enabled);
          localStorage.setItem('buront-v1-save', String(enabled));
          if (enabled) localStorage.setItem('buront-v1-input', source);
          else localStorage.removeItem('buront-v1-input');
        }} />このブラウザーに入力を保存する
      </label>
      {legacyStorage && <div className="notice">旧版の保存データが残っています。<button onClick={() => {
        for (const key of Object.keys(localStorage)) if (/buront|bront/i.test(key) && !key.startsWith('buront-v1-')) localStorage.removeItem(key);
        setLegacyStorage(false);
      }}>旧データを削除</button></div>}
    </section>

    <section ref={results} className="results" aria-labelledby="output-title">
      <div className="section-top">
        <h2 id="output-title">{showExample ? '変換例' : '変換結果'}</h2>
        {showExample ? <span>喫茶店の例</span> : result && <span>{result.candidates.length} 案</span>}
      </div>
      <p role="status" aria-live="polite" className="live-status">{status?.ready || !problem ? message : ''}</p>
      {showExample && <ExampleThread />}
      {result && <ShortfallNote result={result} />}
      {result?.fallback && <pre className="output">{result.fallback.text}</pre>}
      {result?.candidates.map((candidate, index) => {
        const chosen = selectedId === candidate.id;
        return <button className={chosen ? 'candidate selected' : 'candidate'}
          key={candidate.id} aria-pressed={chosen} disabled={busy}
          onClick={() => { setSelectedId(candidate.id); setFeedback(null); setLocks([]); setOperator(''); }}>
          <span className="candidate-header">
            <span>{index + 1} <b>{changeLabel(candidate)}</b> <span>{noveltyLabels[candidate.novelty.classification]}</span></span>
            <strong>{chosen ? '採用中' : 'この案を採用'}</strong>
          </span>
          <p>{candidate.text}</p>
        </button>;
      })}
      {!!result?.reviewCandidates.length && <details>
        <summary>要確認の候補 {result.reviewCandidates.length} 件</summary>
        {result.reviewCandidates.map(candidate => <article key={candidate.id}>
          <p>{candidate.text}</p>
          <p className="note">{candidate.checks.filter(check => check.status !== 'pass').map(check => check.explanation).join(' / ')}</p>
        </article>)}
      </details>}
      {result && selected && <>
        <div className="inline result-actions">
          <button onClick={() => void act(() => navigator.clipboard.writeText(selected.text), '本文をコピーしました。')}>本文をコピー</button>
          <button disabled={busy} onClick={() => void act(() => api('/api/v1/history', {
            method: 'POST', body: JSON.stringify({ jobId, candidateId: selected.id }),
          }), 'このセッションの履歴に保存しました。')}>履歴に保存</button>
        </div>
        <p role="status" className="feedback">{feedback?.area === 'candidate' && feedback.text}</p>
        <CandidateDetails candidate={selected} ir={result.ir} />
        <details>
          <summary>部分再生成</summary>
          <p className="note">残したい部分にチェックを入れてください。再生成後に全文を検査します。</p>
          {selected.plan.nodes.filter(node => ['FactClause', 'RhetoricalClause', 'Reference'].includes(node.type)).map(node =>
            <label className="check" key={node.id}>
              <input type="checkbox" checked={locks.includes(node.id)}
                onChange={event => setLocks(previous => event.target.checked ? [...previous, node.id] : previous.filter(id => id !== node.id))} />
              {node.type === 'FactClause' ? '事実節' : node.id === 'main-quote' ? '中心句' : '結び'}
              「{[...node.text].slice(0, 22).join('')}{[...node.text].length > 22 ? '…' : ''}」を固定
            </label>)}
          <label>操作<select value={operator} onChange={event => setOperator(event.target.value)}>
            <option value="">変更を任せる</option>
            <option value={selected.plan.mainOperator}>同じ方式を使う（{changeLabel(selected)}）</option>
          </select></label>
          <button className="regenerate" disabled={busy || !canSubmit} onClick={() => void submit(true)}>固定して再生成</button>
        </details>
      </>}
      {result && <>
        <details>
          <summary>原文の範囲と再現資料</summary>
          <p>採用範囲　{spanLabel(result.ir.adoptedSpans)}<br />省略範囲　{spanLabel(result.ir.omittedSpans)}</p>
          <p className="note">再現資料には原文、候補、辞書、比較履歴が含まれます。</p>
          <button onClick={() => download('buront-replay.json', result)}>本文を含む再現資料を保存</button>
        </details>
        {result.candidates.length >= 2 && <button className="text-button compare-button" disabled={busy}
          onClick={() => void compare()}>二案を比較評価する</button>}
      </>}
    </section>
    </div>

    {comparison && <section className="comparison" ref={comparisonArea} aria-labelledby="comparison-title">
      <h2 id="comparison-title">比較評価</h2>
      <p>候補の上位二案です。順位と生成方法は伏せています。</p>
      <div className="review-source"><h3>原文</h3><p>{comparison.source}</p></div>
      <ComparisonPair left={comparison.left} right={comparison.right} />
      <div className="settings">
        <label>観点<select value={dimension} onChange={event => {
          setDimension(event.target.value);
          setReason('');
          setFeedback(null);
        }}>
          <option value="S">S　投稿の語り口</option>
          <option value="Q">Q　切り出したい一句</option>
          <option value="C">C　意味の保持</option>
        </select></label>
        <label>評価者ID<input value={annotator} maxLength={64} onChange={event => setAnnotator(event.target.value)} /></label>
      </div>
      <label>判断理由<textarea rows={2} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></label>
      <div className="inline">{reviewChoices.map(choice => <button key={choice} disabled={!annotator.trim()}
        onClick={() => void act(() => api('/api/v1/preferences', {
          method: 'POST', body: JSON.stringify({ comparisonId: comparison.comparisonId, annotatorId: annotator, dimension, choice, reason }),
        }), 'このセッションに評価を保存しました。', 'comparison')}>{choiceLabels[choice]}</button>)}</div>
      <p role="status" className="feedback">{feedback?.area === 'comparison' && feedback.text}</p>
    </section>}
    <footer>
      <details>
        <summary>履歴と評価</summary>
        <p>「履歴に保存」で選んだ候補は、次の変換で似た表現がないか調べるときに使います。「新作」は、用例や履歴と比べた表現上の判定です。</p>
        <p>{status?.capabilities?.learnedStyle || status?.capabilities?.learnedQuoteability
          ? '語り口（S）と一句の魅力（Q）のうち、学習済みの項目は候補どうしの相対評価を表示します。点数は確率を表しません。'
          : '語り口（S）と一句の魅力（Q）の採点機能は未学習です。'}</p>
        <p>操作の対象は、このセッションの履歴と比較評価です。「人間チェック」の回答は別に保存されます。</p>
        <div className="inline">
          <button onClick={() => void act(async () => download('buront-evaluation.json', await api('/api/v1/export')),
            '本文を含む履歴と評価を出力しました。', 'footer')}>本文を含む履歴・評価を出力</button>
          <button className="delete" onClick={() => {
            if (window.confirm('このセッションの履歴、比較評価、生成結果を削除しますか？')) {
              invalidate();
              void act(() => api('/api/v1/history', { method: 'DELETE' }),
                '履歴・評価・生成結果を削除しました。', 'footer');
            }
          }}>履歴と評価を削除</button>
        </div>
        <p role="status" className="feedback">{feedback?.area === 'footer' && feedback.text}</p>
      </details>
    </footer>
    </>}
  </main>;
}
const actLabels: Record<string, string> = { observation: '状況', achievement: '成果', unresolved: '残件', prospect: '予定', gratitude: '感謝', warning: '注意', rebuttal: '反論', self_justification: '自己弁護', question: '問い', reported: '発言', conditional: '条件' };
const anchorLabels: Record<string, string> = { reply: '返信', evaluation: '評価', agreement: '同意', evidence: '根拠', vocative: '呼びかけ', gratitude: '感謝', unknown: '用途未確定' };
const constructionLabels: Record<string, string> = { plain: '標準', explanation: '説明を添える', digression: '説明から一言を添える', inference: '「つまり」でまとめる', parenthetical: '括弧で補足する', be_question: '「だべ？」で問いかける', question: '「だろう」で問いかける' };
function CandidateDetails({ candidate, ir }: { candidate: Candidate; ir: DocumentIR }) {
  const { plan } = candidate;
  const edits = plan.rewrite?.edits ?? plan.construction?.lexicalEdits ?? [];
  const sourceSlice = (span: { start: number; end: number }) => [...ir.source.raw].slice(span.start, span.end).join('');
  return <div className="candidate-details">
    <details><summary>構成と焦点</summary>
      {plan.intentPlan && <p>中心句の焦点　{actLabels[plan.intentPlan.act]}「{sourceSlice(plan.intentPlan.targetSpan)}」</p>}
      {plan.narrative && <><p>{plan.narrative.orderingReason}</p><ol className="narrative-list">{plan.narrative.displayOrder.map(id => {
        const unit = plan.narrative!.units.find(unit => unit.id === id)!;
        return <li key={id}><strong>{actLabels[unit.role]}</strong><span className="note">原文の {plan.narrative!.sourceOrder.indexOf(id) + 1} 番目</span><p>{sourceSlice(unit.sourceSpan)}</p></li>;
      })}</ol></>}
      {!!ir.anchors.length && <p>参照：{ir.anchors.map(anchor => `${anchor.raw}（${anchorLabels[anchor.usage]}）`).join('、')}</p>}
      {plan.surface && <p className="note">語り方：{constructionLabels[plan.surface.constructionId] ?? plan.surface.constructionId}。語法の用例と、新しく組み立てた句は区別しています。</p>}
    </details>
    <details><summary>原文との対応・検査</summary>
      <p className="note">{candidate.verificationScope}</p>
      <p className="legend">緑は原文、青は言い換え、黄は追加表現、紫は別文からの引用です。</p>
      <AnnotatedText candidate={candidate} />
      <ul>{candidate.checks.map(check => <li key={check.code}><strong>{check.status === 'pass' ? '確認' : check.status === 'fail' ? '不適合' : '未確認'} · {check.code}</strong> {check.explanation}</li>)}</ul>
    </details>
    {plan.construction && <details>
      <summary>登録構文の変更箇所</summary>
      <p className="note">原文の語を登録済みの構文に当てはめています。意味が変わっていないか、原文と見比べてください。</p>
      <ul>{plan.construction.edits.map((edit, index) => <li key={index}>
        <strong>「{edit.from}」→「{edit.to}」</strong>
        <p className="note">{edit.constructionId} / {candidate.evidence.find(item => edit.evidenceIds.includes(item.id))?.text}</p>
      </li>)}</ul>
    </details>}
    {!!edits.length && <details>
      <summary>語句の変更箇所</summary>
      <p className="note">出典は収録ログでの使用例です。語の発祥やブロント語固有の表現であることを示すものではありません。</p>
      <ul>{edits.map((edit, index) => <li key={index}>
        <strong>「{edit.from}」→{edit.to === '\n' ? '改行' : edit.to === '' ? '削除' : `「${edit.to}」`}</strong>
        <p className="note">{candidate.evidence.find(item => edit.evidenceIds.includes(item.id))?.text}</p>
      </li>)}</ul>
    </details>}
    <details><summary>語り方・根拠・新規性</summary>
      <p>{plan.mainOperator} / {actLabels[plan.intent] ?? plan.intent} / {plan.family}</p><p>{plan.backTranslation}</p>
      <p>S：{candidate.scores.S === null ? '未学習' : candidate.scores.S.toFixed(2)}　Q：{candidate.scores.Q === null ? '未学習' : candidate.scores.Q.toFixed(2)}　長さ・構成：規則検査（自然さは未評価）</p><p>{candidate.novelty.window}</p>
      {candidate.evidence.map(item => <blockquote key={item.id}><small>{item.kind === 'direct_quote' ? '原句の引用' : item.kind === 'construction_evidence' ? '語法の用例' : '語彙の用例'}</small><p>{item.text}</p>{item.url && /^https?:\/\//u.test(item.url) && <a href={item.url} rel="noreferrer" target="_blank">出典を確認</a>}</blockquote>)}
    </details>
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);

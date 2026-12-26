import { useEffect, useRef, useState, type ReactNode } from 'react';
import { reviewChoices, reviewDimensions, type PublicReview, type ReviewRatings, type ReviewChoice } from '../../../packages/evaluation/review-types';

// The API always uses left/right, even when the reader sees a vertical pair.
function Side({ side }: { side: 'left' | 'right' }) {
  return <>
    <span className="across">{side === 'left' ? '左' : '右'}</span>
    <span className="stacked">{side === 'left' ? '上' : '下'}</span>
  </>;
}

export function ComparisonPair({ left, right }: { left: string; right: string }) {
  return <div className="pair review-pair">
    <article><h3><Side side="left" />の案</h3><p>{left}</p></article>
    <article><h3><Side side="right" />の案</h3><p>{right}</p></article>
  </div>;
}

export const choiceLabels: Record<ReviewChoice, ReactNode> = {
  left: <><Side side="left" />がよい</>,
  right: <><Side side="right" />がよい</>,
  tie: '同程度', both_bad: '両方だめ', cannot_judge: '判断できない',
};
const prompts = { S: 'ブロント語の語り口に近いのは？', Q: '一つの句として切り出して使いたいのは？', C: '原文の意味と状況に合っているのは？' };
const hints = { S: '掲示板でこんなふうに話す人がいそうか、理屈の運びや口調で選んでください。', Q: '前後の説明なしで通じるか、読み返したくなるかで選んでください。', C: '人や数字、否定の有無、もう済んだこととこれからの予定に注目してください。' };
type Props = { api: (url: string, options?: RequestInit) => Promise<any> };
type Draft = { ratings: Partial<ReviewRatings>; reason: string };
export function ReviewPanel({ api }: Props) {
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState(() => new Map<string, Draft>());
  function edit(key: string, draft?: Draft) {
    setDrafts(current => {
      const next = new Map(current);
      if (draft) next.set(key, draft);
      else next.delete(key);
      return next;
    });
  }
  const [pack, setPack] = useState<PublicReview | null>(null), [index, setIndex] = useState(0);
  const [message, setMessage] = useState('比較セットを読み込んでいます…');
  const navigation = useRef<HTMLDivElement>(null);
  const annotator = 'local-reviewer', item = pack?.items[index], complete = !!pack && pack.answers.length === pack.items.length;
  useEffect(() => {
    let disposed = false;
    api('/api/v1/review').then((data: PublicReview) => {
      if (disposed) return;
      setPack(data); const unanswered = data.items.findIndex(item => !data.answers.some(answer => answer.itemId === item.id));
      setIndex(Math.max(0, unanswered)); setMessage(data.answers.length ? '保存した回答から再開しました。' : '');
    }).catch(error => { if (!disposed) setMessage(error.message.includes('REVIEW_NOT_PREPARED') ? '現在、評価をお願いする比較セットはありません。' : error.message); });
    return () => { disposed = true; };
    // The parent API uses a stable token ref; rerenders must not reset a rating.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const key = item?.id ?? '';
  const saved = pack?.answers.find(answer => answer.itemId === item?.id);
  const { ratings, reason }: Draft = drafts.get(key) ?? saved ?? { ratings: {}, reason: '' };
  useEffect(() => {
    const row = navigation.current;
    if (row && row.getBoundingClientRect().top < 0) row.scrollIntoView({ block: 'start' });
  }, [index]);
  const source = item && <div className="review-source"><h3>原文</h3><p>{item.source}</p></div>;
  async function save() {
    if (!pack || !item || saving || reviewDimensions.some(dimension => !ratings[dimension])) return;
    setSaving(true);
    try {
      const result = await api('/api/v1/review/ratings', { method: 'POST', body: JSON.stringify({ batchId: pack.batchId, itemId: item.id, annotatorId: annotator, ratings, reason }) });
      const answers = [...pack.answers.filter(answer => answer.itemId !== item.id), result.answer];
      edit(key);
      setPack({ ...pack, answers });
      const next = pack.items.findIndex((candidate, i) => i > index && !answers.some(answer => answer.itemId === candidate.id));
      const first = pack.items.findIndex(candidate => !answers.some(answer => answer.itemId === candidate.id));
      if (next >= 0 || first >= 0) setIndex(next >= 0 ? next : first);
      setMessage(`回答を端末に保存しました（${answers.length} / ${pack.items.length}件）。`);
    } catch (error) { setMessage((error as Error).message); }
    finally { setSaving(false); }
  }
  async function exportResults() {
    try {
      const data = await api('/api/v1/review/export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `buront-human-review-${pack!.batchId.slice(0, 12)}.json`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('回答と、伏せていた生成方法を出力しました。');
    } catch (error) { setMessage((error as Error).message); }
  }
  return <section className="human-review" aria-labelledby="review-title">
    <div className="section-top">
      <h2 id="review-title">人間チェック</h2>
      {pack && <span>{pack.answers.length} / {pack.items.length} 件回答済み</span>}
    </div>
    {pack && <p>語り口、一句としての面白さ、意味の三つを比べます。生成方法と順位は伏せています。</p>}
    <p role="status" aria-live="polite">{message}</p>
    {complete && <div className="notice"><strong>全件の判定を保存しました。</strong><p>必要なら各回答を見直せます。評価結果を出力すると、伏せていた生成方法も確認できます。</p><button onClick={() => void exportResults()}>評価結果を出力</button></div>}
    {pack && item && <>
      <div className="review-navigation" ref={navigation}>
        <button disabled={saving || index === 0} onClick={() => setIndex(index - 1)}>前の比較</button>
        <strong>比較 {index + 1} / {pack.items.length}</strong>
        <button disabled={saving || index + 1 === pack.items.length} onClick={() => setIndex(index + 1)}>次の比較</button>
      </div>
      {source}
      <ComparisonPair left={item.left} right={item.right} />
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        {reviewDimensions.map(dimension =>
          <fieldset key={dimension} disabled={saving}>
            <legend>{prompts[dimension]}</legend>
            <p className="note">{hints[dimension]}</p>
            <div className="review-options">
              {reviewChoices.map(choice => <label key={choice}>
                <input type="radio" name={`rating-${dimension}`} value={choice} checked={ratings[dimension] === choice}
                  onChange={() => edit(key, { ratings: { ...ratings, [dimension]: choice }, reason })} />
                <span>{choiceLabels[choice]}</span>
              </label>)}
            </div>
          </fieldset>)}
        <label htmlFor="review-reason">気になった点・直してほしい点（任意）</label><textarea id="review-reason" rows={3} maxLength={2000} value={reason} disabled={saving} onChange={event => edit(key, { ratings, reason: event.target.value })} />
        <p className="note">保存するとこの端末で再開できます。前後に移動しただけでは保存されません。</p>
        <div className="actions"><button className="primary" type="submit" disabled={saving || reviewDimensions.some(dimension => !ratings[dimension])}>{saving ? '保存しています…' : 'この判定を保存して進む'}</button></div>
      </form>
    </>}
  </section>;
}

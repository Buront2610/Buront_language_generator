const cafe = '私は喫茶店でいつものを頼んだ。私の怒りが頂点に達した。水が出てきたからだ。';

export const examples = [
  { label: '喫茶店', source: cafe },
  { label: '常連', source: '私は近所の喫茶店の常連だ。何も言わなくてもいつものが出てくる。水だ。' },
  { label: '閉店', source: '私は近所の喫茶店に出向いた。私の怒りが頂点に達した。店が閉まっていたからだ。' },
  { label: '時間切れ', source: '既に時間切れです。' },
  { label: '報告', source: '田中がAを復旧した。Bは停止中で、私は明日確認する。' },
];

// These are example posts, separate from the current session and its history.
export function ExampleThread() {
  return <div className="example-thread">
    <article>
      <h3>1 <b>名無しさん</b> <span>原文</span></h3>
      <p>{cafe}</p>
    </article>
    <article>
      <h3>2 <b>名も無きナイト</b> <span>「喫茶店」の変換例</span></h3>
      <p>俺は喫茶店でいつものを頼んだ<br />
        俺の怒りが有頂天になった<br />
        何故なら水が出てきたからだ</p>
    </article>
    <article>
      <h3>3 <b>名も無きナイト</b> <span>「常連」の変換例</span></h3>
      <p>俺は近所の喫茶店の常連だからな<br />
        何も言わなくてもいつものが出てくる<br />
        水だ</p>
    </article>
  </div>;
}

# dtwin bike

実在の道を、実際の勾配で走るスマートトレーナー用 Web アプリ。公開版: <https://humo-tech.github.io/dtwin-bike/>（Garmin 連携は手元で動かすときだけ。AI コーチの声がけには自分の API キーが要る）

```bash
pnpm install
pnpm dev                    # http://localhost:3000（Chrome / Edge）
pnpm build && pnpm start    # 本番ビルド
pnpm test && pnpm typecheck
```

## 使い方

1. 地図をクリックして経由点を置く（ドラッグで移動、右クリックで削除）か、GPX / FIT を読み込む。読み込んだ軌跡は GPS のずれを直して OpenStreetMap の道に沿わせる（「元の軌跡に戻す」で戻せる。道と重ならない軌跡はそのまま使う）。
2. 保存して「走る」。トレーナー（FTMS）、パワーメーター、心拍計を Bluetooth でつなぐ（パワーメーターがあればその値を優先）。なければデモ走行（↑ / ↓ でパワー、`c` でカメラ）。
3. 終了後に FIT をダウンロードし、Garmin Connect の[インポート](https://connect.garmin.com/modern/import-data)に入れる。

ルートと走行記録はブラウザの IndexedDB に保存される（サイトデータを消すと消える）。

## GitHub Pages で公開する

`main` に push すると、テストのあと `.github/workflows/pages.yml` が公開する。最初に一度だけ、リポジトリの Settings → Pages → Source を「GitHub Actions」にする。

Pages はファイルを配るだけなので、サーバーの要る Garmin 連携は出ない。AI コーチの声がけは、使う人が走行画面の「走る前の準備」に自分の API キーを入れると使える。キーはそのブラウザにだけ残り（既定ではタブを閉じるまで）、ブラウザから Google に直接送られる。公開物にキーは入らない。GitHub の Secrets にも入れないこと（ビルドすると誰でも読めるファイルに入ってしまう）。「覚えておく」を選ぶと、同じ `<ユーザー名>.github.io` の他のページからも読める場所に残る。それ以外は同じで、ルートと走行記録は見る人それぞれのブラウザに保存される。手元で作るには `pnpm build:pages`（`.output/public` にできる）。

## データ

| 用途 | 提供元 |
| --- | --- |
| ベクトルタイル | [OpenFreeMap](https://openfreemap.org)（OpenStreetMap / OpenMapTiles スキーマ）。スタイルは `app/lib/map.ts` |
| 地形・標高 | [Mapterhorn](https://mapterhorn.com)（日本は国土地理院の 1 / 5 / 10 m DEM） |
| 経路 | [BRouter](https://brouter.de) の `moped`（車道のみ、自動車専用道は避ける）。つながらなければ `fastbike`、FOSSGIS の OSRM（bike）の順。どちらも公共サーバーなので、多人数に公開するなら自前で立てる |

読み込んだ軌跡は、ベクトルタイルの道路のうち全体として最もありそうな並びに当てはめる（`app/lib/matching.ts`）。計算はブラウザの中だけで行い、軌跡をどこにも送らない。

勾配は 10 m ごとに標高を取り、ならして求める（`app/lib/course.ts`）。DEM は地表の高さなので、橋とトンネルは両端を直線で結ぶ。橋とトンネルの場所は、どのルートでもベクトルタイルの道路（`brunnel`）と突き合わせて判定する（`streets.ts`）。

## 街並み

ライド中の建物は、OpenStreetMap の形と高さから Three.js で組み立てる（`app/lib/city.ts`、`cityMesh.ts`、`cityShader.ts`）。窓明かり・店先・看板・瓦屋根は形と高さから決めた想像で、実在の店や外観ではない。走る道も Three.js で、幅と車線は OSM の道路種別から決め、路肩・ガードレール・街灯を付ける（`road.ts`、`roadPath.ts`、`roadShader.ts`）。橋には欄干と橋脚が付く（`bridge.ts`）。コースから 150 m 以内の道と交差点も Three.js（`crossroads.ts`、`sideStreets.ts`）で、横断歩道と停止線は道の種別から決めた想像。路肩の光るラインは勾配の色。トンネルは内部も描く（`tunnel.ts`。MapLibre のカメラは地中に入れないので、中では Three.js だけで画面を描く）。遠くの道・高速道路・歩道・地形・地名は MapLibre が描く。川・沢・湖は MapLibre の水面に、OSM の水路の向きへ流れる水の模様と岸の白波を重ねる（`water.ts`）。木は OSM の森林の中に立つ（`scenery.ts`）。道ばたのもの（`roadside.ts`）も想像で、建物が並ぶところには歩道・植え込み・電柱と電線・自販機、それ以外には草花・デリネーター・石垣を置く。草花は左右別々に 80 m 前後で植生が変わる（`verge.ts`。ススキ・コスモス・アジサイ・ヒマワリ・竹・雑木など 8 種類）。走った距離 1 km ごとに風船、5 km ごとに風船のアーチ、10 km ごとに金色の二重アーチと熱気球と紙吹雪が出る（`milestones.ts`。トンネルの中には出ない）。曲がり角には、50 m ほど手前に黄色い警戒標識、カーブの外側に矢印板が立つ（`turns.ts`、`cornerSigns.ts`。位置は道の形から決めた想像で、実際の標識ではない）。時間帯は夕方・昼・夜から選ぶか、コースの場所の現在時刻に合わせられる（`light.ts`、`sun.ts`）。

## Garmin 連携（2026 年 12 月時点）

- **取り込み**: [Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/) で本人の過去のアクティビティをルートにできる。[API キー](https://connect.garmin.com/app/settings/personalApiToken)を `.env` の `NUXT_GARMIN_API_KEY` に入れる（`.env.example`）。保存済みコースは Personal API の対象外なので、ファイルで読み込む。
- **書き出し**: Personal API は読み取り専用なので、FIT を手動でインポートする。

`/api/garmin/*` と次の `/api/voice/*` には認証がなく、キーの持ち主のデータを返したり、料金を発生させたりする。キーを設定したままインターネットに公開しないこと（`pnpm start` は 127.0.0.1 だけで待ち受ける）。

## AI コーチの声がけ

登りの手前と頂上、5 km ごとのラップ、残り 1 km、ゴール、パワーや心拍の変化、地名や名所のそばで、コーチがひとこと話す（設定で切れる）。いつ話すかはアプリが決め（`app/lib/coach.ts`）、言葉は Gemini API（`gemini-3.5-flash-lite`。混雑時は `gemini-3.1-flash-lite`）、声は Gemini の音声合成（`gemini-3.8-flash-lite-tts`、だめなら `gemini-3.8-flash-tts`）が場面に合わせた話し方で作る。混雑や回数制限で使えないときは、Google Cloud Text-to-Speech の Chirp 3 HD が同じ名前の声で代わる（`shared/coachLine.ts`）。1 回ごとに両方の料金がかかる。

1. 文章: [Google AI Studio](https://aistudio.google.com/api-keys) で API キーを作り、`.env` の `NUXT_GEMINI_API_KEY` に入れる
2. 声: Google Cloud で Text-to-Speech API を有効にし、その API だけに制限した API キーを `.env` の `NUXT_GOOGLE_TTS_API_KEY` に入れる。声は `NUXT_COACH_VOICE` で変えられる（既定は `Laomedeia`＝元気な女声。ほかに `Sulafat`＝温かい女声、 `Achird`＝親しみやすい男声、`Puck`＝明るい男声など）。Gemini の無料枠では音声はモデルごとに 1 分 3 回・1 日 10 回まで（2027 年 1 月時点）。足りなければキーのプロジェクトで課金を有効にする

Gemini には走行の数値（距離・時間・速度・パワー・心拍・勾配）と近くの地名、話す文を、Text-to-Speech には話す文を送る。名前・座標・ルート名は送らない。Gemini の無料枠では、送った内容が Google の製品改善に使われ、人が読むこともある。避けるには、キーのプロジェクトで課金を有効にする（[規約](https://ai.google.dev/gemini-api/terms)）。

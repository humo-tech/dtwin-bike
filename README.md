# dtwin bike

実在の道を、実際の勾配で走るスマートトレーナー用 Web アプリ。公開版: <https://humo-tech.github.io/dtwin-bike/>（Garmin 連携は手元で動かすときだけ。AI コーチの声がけには自分の API キーが要る）

```bash
pnpm install
pnpm dev                    # http://localhost:3000（Chrome / Edge）
pnpm build && pnpm start    # 本番ビルド
pnpm test && pnpm typecheck
```

## 使い方

1. 地名を検索して場所を出し、地図をクリックして経由点を置く（ドラッグで移動、右クリックで削除）か、ファイル（GPX / FIT / KML）を読み込む。読み込んだ軌跡は GPS のずれを直して OpenStreetMap の道に沿わせる（「元の軌跡に戻す」で戻せる。道と重ならない軌跡はそのまま使う）。

   大まかな点だけからも作れる。点がまばら（間隔がおおむね 200 m 超）な GPX / KML（Google マイマップの書き出しなど）、座標の CSV を読み込むか、「点を貼る」に「緯度, 経度」の一覧か Google マップの「ルート」の URL を貼ると、点を経由点にして道をつなぐ。短縮 URL と地名は読めない。点が多いときは形をよく表す 40 点に減らす。

   「周回を作る」は、起点から指定の距離（5〜150 km）で戻ってくる道を探す（`app/lib/loop.ts`）。押すたびに違う向きで探す。距離は 1 割ほどずれることがあり、山あいなど道の少ない所では往復に近くなる。
2. 保存して「走る」。トレーナー（FTMS）、パワーメーター、心拍計を Bluetooth でつなぐ（パワーメーターがあればその値を優先）。なければデモ走行（↑ / ↓ でパワー）。
3. 終了後に FIT をダウンロードし、Garmin Connect の[インポート](https://connect.garmin.com/modern/import-data)に入れる。

Bluetooth の接続に失敗すると、しばらく待って自動でやり直し、2 回までつなぎ直す（1 分ほどかかることがある）。それでもだめなら、止まった段階（接続・機能の確認・測定値の受信・負荷の操作）と機種名を表示する。ペアリングの確認が出たら許可する。多くの機器は同時につながる相手の数が限られるので、ほかのアプリやサイクルコンピューターとの接続を切り、クランクをまわして起こしてから試す。パソコンの Bluetooth 設定に機器の登録が残っていると失敗することがあり、そのときは登録を削除する。Garmin Rally 110/210 は最初に一度、安全なペアリングが要る。Garmin Connect アプリでペアリングモード（Pairing Mode）を有効にし、LED が赤紫に点滅している間に接続して、パソコンに出る確認を許可する（だめなら、接続タイプを「オープン接続を許可」（Allow Open Connections）にする）。

走行画面で変えられるもの:

- カメラ: 一人称（既定。速いほど低くなる）・追走・ドローン（40 秒ごとに後ろ・横・前とゆっくり回る）。`c` でも切り替わる
- 断面図には心拍・パワー・スピードのグラフが 20 秒ごとに順に重なる
- 時間帯: 現在時刻（既定。コースの場所の太陽に合わせる）・夕方・昼・夜
- 風: 吹いてくる方角（8 方位）と強さ（5 段階、平均 2〜12 m/s）。強弱と向きが揺らぎ、速度とトレーナーの負荷の両方に効く。トンネルの中では止む
- 走りの設定: 勾配の再現度（トレーナーに送る勾配の割合）、疾走感（視野の広さなど）、AI コーチの声がけ
- ミニマップ: クリックでコース全体

ルートの名前は、下のパネルの「名前」か、保存したルートの ✎ で変えられる。ルートと走行記録は、× で消しても 10 秒間は「元に戻す」で戻せる。どちらもブラウザの IndexedDB に保存される（サイトデータを消すと消える）。

## GitHub Pages で公開する

`main` に push すると、テストのあと `.github/workflows/pages.yml` が公開する。最初に一度だけ、リポジトリの Settings → Pages → Source を「GitHub Actions」にする。

Pages はファイルを配るだけなので、サーバーの要る Garmin 連携は出ない。AI コーチの声がけは、使う人が走行画面の「走る前の準備」に自分の API キーを入れると使える。キーはそのブラウザにだけ残り（既定ではタブを閉じるまで）、ブラウザから Google に直接送られる。公開物にキーは入らない。GitHub の Secrets にも入れないこと（ビルドすると誰でも読めるファイルに入ってしまう）。「覚えておく」を選ぶと、同じ `<ユーザー名>.github.io` の他のページからも読める場所に残る。それ以外は同じで、ルートと走行記録は見る人それぞれのブラウザに保存される。手元で作るには `pnpm build:pages`（`.output/public` にできる）。

## データ

| 用途 | 提供元 |
| --- | --- |
| ベクトルタイル | [OpenFreeMap](https://openfreemap.org)（OpenStreetMap / OpenMapTiles スキーマ）。スタイルは `app/lib/map.ts` |
| 地形・標高 | [Mapterhorn](https://mapterhorn.com)（日本は国土地理院の 1 / 5 / 10 m DEM。細かいデータのない国では 30 m 級で補うので、勾配は大まかになる） |
| 地名検索 | [Photon](https://photon.komoot.io)（OpenStreetMap のデータ、オープンソース）。公共サーバーは「ごくたまの検索」向けなので、検索ボタンを押したときだけ問い合わせる。入力した言葉と、地図のおおよその場所（約 10 km 単位）を送る。多くの人が使うなら自前で立てる |
| 経路 | [BRouter](https://brouter.de) の `moped`（車道のみ、自動車専用道は避ける）。つながらなければ `fastbike`、FOSSGIS の OSRM（bike）の順。どちらも公共サーバーなので、多人数に公開するなら自前で立てる |

読み込んだ軌跡は、ベクトルタイルの道路のうち全体として最もありそうな並びに当てはめる（`app/lib/matching.ts`）。計算はブラウザの中だけで行い、軌跡をどこにも送らない。

勾配は 10 m ごとに標高を取り、移動平均 120 m 分ほどの強さでならして求める（ガウス平滑、`app/lib/course.ts` の `SIGMA_M`）。DEM は地表の高さなので、橋とトンネルは両端を直線で結ぶ。橋とトンネルの場所は、どのルートでもベクトルタイルの道路（`brunnel`）と突き合わせて判定する（`streets.ts`）。

## 街並み

走行画面はすべて Three.js が描く（MapLibre は計画画面とミニマップだけ）。形と位置は OpenStreetMap から取り、そこにない見た目は想像で補う（実在の店・外観・標識ではない）。

| もの | 実データ | 想像 | コード |
| --- | --- | --- | --- |
| 建物 | 形と高さ | 窓明かり・店先・看板（その国の言葉）・壁と屋根（日本・イギリスはその国らしく） | `region.ts`、`city.ts`、`signWords.ts`、`cityMesh.ts`、`cityShader.ts` |
| 走る道 | 位置と道路種別 | 幅と車線（種別から）、路肩・ガードレール・街灯。路肩の光る線は勾配の色 | `road.ts`、`roadPath.ts`、`roadShader.ts` |
| 周りの道と交差点 | コースから 150 m 以内の道 | 横断歩道と停止線 | `sideStreets.ts`、`crossroads.ts` |
| 橋・トンネル | 場所 | 欄干・橋脚、トンネルの内部 | `bridge.ts`、`tunnel.ts` |
| 川・沢・湖 | 位置と流れの向き | 水の模様、岸の白波 | `water.ts` |
| 木 | 森林の範囲 | 1 本ごとの位置 | `scenery.ts` |
| 道ばた | なし | 町では歩道・植え込み・街灯と、国に応じて電柱・自販機・点字ブロック、それ以外では石垣・デリネーターと、80 m 前後で変わる 8 種類の草花 | `roadside.ts`、`verge.ts` |
| 曲がり角の標識 | 道の形 | 50 m ほど手前の黄色い標識、外側の矢印板 | `turns.ts`、`cornerSigns.ts` |
| 距離の目印 | 走った距離 | 1 km ごとに風船、5 km ごとにアーチ、10 km ごとに金の二重アーチと熱気球（トンネルの中には出ない） | `milestones.ts` |

光と空の色は時間帯で変わる（`light.ts`、`sun.ts`）。コードはどれも `app/lib` にある。

## 風

向かい風・横風・追い風を、進む向きと風から空気抵抗として計算する（`app/lib/wind.ts`、`physics.ts`）。風速を受け取らないトレーナーもあるので、抵抗の増減を勾配に換算し、坂の勾配に足して送る（180 W で走るとき、6 m/s の向かい風は 3% ほどの坂に当たる）。「勾配の再現度」はこれにも掛かる。建物や山による風よけは考えない。

## Garmin 連携（2026 年 12 月時点）

- **取り込み**: [Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/) で本人の過去のアクティビティをルートにできる。[API キー](https://connect.garmin.com/app/settings/personalApiToken)を `.env` の `NUXT_GARMIN_API_KEY` に入れる（`.env.example`）。保存済みコースは Personal API の対象外なので、ファイルで読み込む。
- **書き出し**: Personal API は読み取り専用なので、FIT を手動でインポートする。

`/api/garmin/*` と次の `/api/voice/*` には認証がなく、キーの持ち主のデータを返したり、料金を発生させたりする。キーを設定したままインターネットに公開しないこと（`pnpm start` は 127.0.0.1 だけで待ち受ける）。

## AI コーチの声がけ

登りの手前と頂上、5 km ごとのラップ、残り 1 km、ゴール、パワーや心拍の変化、地名や名所のそばで、コーチがひとこと話す（設定で切れる）。いつ話すかはアプリが決め（`app/lib/coach.ts`）、言葉は Gemini API（`gemini-3.5-flash-lite`。混雑時は `gemini-3.1-flash-lite`）、声は Gemini の音声合成（`gemini-3.8-flash-lite-tts`、だめなら `gemini-3.8-flash-tts`）が場面に合わせた話し方で作る。混雑や回数制限で使えないときは、Google Cloud Text-to-Speech の Chirp 3 HD が同じ名前の声で代わる（`shared/coachLine.ts`）。1 回ごとに両方の料金がかかる。

1. 文章: [Google AI Studio](https://aistudio.google.com/api-keys) で API キーを作り、`.env` の `NUXT_GEMINI_API_KEY` に入れる
2. 声: Google Cloud で Text-to-Speech API を有効にし、その API だけに制限した API キーを `.env` の `NUXT_GOOGLE_TTS_API_KEY` に入れる。声は `NUXT_COACH_VOICE` で変えられる（既定は `Laomedeia`＝元気な女声。ほかに `Sulafat`＝温かい女声、 `Achird`＝親しみやすい男声、`Puck`＝明るい男声など）。Gemini の無料枠では音声はモデルごとに 1 分 3 回・1 日 10 回まで（2027 年 1 月時点）。足りなければキーのプロジェクトで課金を有効にする

Gemini には走行の数値（距離・時間・速度・パワー・心拍・勾配）と近くの地名、話す文を、Text-to-Speech には話す文を送る。名前・座標・ルート名は送らない。Gemini の無料枠では、送った内容が Google の製品改善に使われ、人が読むこともある。避けるには、キーのプロジェクトで課金を有効にする（[規約](https://ai.google.dev/gemini-api/terms)）。

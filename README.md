# dtwin bike

実在の道を、実際の勾配で走るスマートトレーナー用 Web アプリ。

```bash
pnpm install
pnpm dev                    # http://localhost:3000（Chrome / Edge）
pnpm build && pnpm start    # 本番ビルド
pnpm test && pnpm typecheck
```

## 使い方

1. 地図をクリックして経由点を置く（ドラッグで移動、右クリックで削除）か、GPX / FIT を読み込む。
2. 保存して「走る」。トレーナー（FTMS）、パワーメーター、心拍計を Bluetooth でつなぐ（パワーメーターがあればその値を優先）。なければデモ走行（↑ / ↓ でパワー、`c` でカメラ）。
3. 終了後に FIT をダウンロードし、Garmin Connect の[インポート](https://connect.garmin.com/modern/import-data)に入れる。

ルートと走行記録はブラウザの IndexedDB に保存される（サイトデータを消すと消える）。

## データ

| 用途 | 提供元 |
| --- | --- |
| ベクトルタイル | [OpenFreeMap](https://openfreemap.org)（OpenStreetMap / OpenMapTiles スキーマ）。スタイルは `app/lib/map.ts` |
| 地形・標高 | [Mapterhorn](https://mapterhorn.com)（日本は国土地理院の 1 / 5 / 10 m DEM） |
| 経路 | [BRouter](https://brouter.de) の `moped`（車道のみ、自動車専用道は避ける）。つながらなければ `fastbike`、FOSSGIS の OSRM（bike）の順。どちらも公共サーバーなので、多人数に公開するなら自前で立てる |

勾配は 10 m ごとに標高を取り、ならして求める（`app/lib/course.ts`）。DEM は地表の高さなので、橋とトンネルは両端を直線で結ぶ。橋とトンネルの場所は、どのルートでもベクトルタイルの道路（`brunnel`）と突き合わせて判定する（`streets.ts`）。

## 街並み

ライド中の建物は、OpenStreetMap の形と高さから Three.js で組み立てる（`app/lib/city.ts`、`cityMesh.ts`、`cityShader.ts`）。窓明かり・店先・看板・瓦屋根は形と高さから決めた想像で、実在の店や外観ではない。走る道も Three.js で、幅と車線は OSM の道路種別から決め、路肩・ガードレール・街灯を付ける（`road.ts`、`roadPath.ts`、`roadShader.ts`）。橋には欄干と橋脚が付く（`bridge.ts`）。コースから 150 m 以内の道と交差点も Three.js（`crossroads.ts`、`sideStreets.ts`）で、横断歩道と停止線は道の種別から決めた想像。路肩の光るラインは勾配の色。トンネルは内部も描く（`tunnel.ts`。MapLibre のカメラは地中に入れないので、中では Three.js だけで画面を描く）。遠くの道・高速道路・歩道・地形・水面・地名は MapLibre が描く。木は OSM の森林の中に立つ（`scenery.ts`）。道ばたのもの（`roadside.ts`）も想像で、建物が並ぶところには歩道・植え込み・電柱と電線・自販機、それ以外には草花・デリネーター・石垣を置く。

## Garmin 連携（2026 年 12 月時点）

- **取り込み**: [Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/) で本人の過去のアクティビティをルートにできる。[API キー](https://connect.garmin.com/app/settings/personalApiToken)を `.env` の `NUXT_GARMIN_API_KEY` に入れる（`.env.example`）。保存済みコースは Personal API の対象外なので、ファイルで読み込む。
- **書き出し**: Personal API は読み取り専用なので、FIT を手動でインポートする。

## intervals.icu 連携

[API キー](https://intervals.icu/settings)（Developer Settings）を `.env` の `NUXT_INTERVALS_API_KEY` に入れると、走行記録を送れる。intervals.icu から Garmin へ、完了した走行を送る機能は見つかっていない。

`/api/garmin/*` と `/api/intervals/*` には認証がなく、キーの持ち主のデータを返したり、その人のアカウントに書き込んだりする。キーを設定したままインターネットに公開しないこと（`pnpm start` は 127.0.0.1 だけで待ち受ける）。

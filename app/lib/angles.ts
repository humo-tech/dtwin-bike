// What a line from the coach is to be about this time, or they'd all come out alike: dealt like cards, none again
// until all of its kind have been
import type { Cue } from './coach'

const PUSH = ['短く言い切る。数字なし', '呼吸のリズムに触れる', '相手に問いかける', '体の使い方をひとつ（骨盤・かかと・引き足など）', '気持ちの持ち方をひとつ', '今のうちに整えて、また上げていこうと誘う']
export const ANGLES: Record<Cue['kind'], string[]> = {
  climb: ['勾配の数字から、どのくらいの坂かをたとえる', 'ギアとケイデンスの選び方', '座ったまま登るか、立ちこぎを交ぜるか', '坂を短く区切って考える', '呼吸の合わせ方', '肩や手の力を抜く', '坂が好きになるようなひとこと', '登りきったときの達成感'],
  top: ['登った高さを身近なものにたとえる', '思いきりほめる。助言なし', '水分補給', '深い呼吸', '下りや平地での脚の回し方', '登りきった気分を問いかける', '次の登りまでの過ごし方'],
  lap: ['タイムだけを歯切れよく', '今の速さにからめる', 'ここまでの積み重ねをほめる', '次の5キロの目標をひとつ', '水分補給', '姿勢を整える', '合計の距離を身近なものにたとえる'],
  'last-km': ['残りをひと息にたとえる', '出しきるか、流すかを問いかける', 'ここまでの道のりを思い出させる', '脚の回転を上げる', '短い言葉を重ねて盛り上げる'],
  finish: ['距離をほめる', '登った高さをほめる', '時間をほめる', 'クールダウンのやり方を具体的に', '水分と食事', '次に走るのが楽しみになるひとこと'],
  'power-down': PUSH,
  'power-up': ['驚いてみせる', '上げすぎないコツ', '今の脚の感じを問いかける', 'この調子を短く後押しする', '呼吸のリズムに触れる', '何が良いのかをひとつほめる'],
  'heart-up': ['ゆっくり吐く呼吸', 'ギアをひとつ軽くする', '肩・あごの力を抜く', '水をひと口', '少しだけペースを落とす', '話せるくらいの余裕かを問いかける'],
  place: ['どちら側にあるかを教える（side がなければ、すぐそばだと伝える）', '近くを走っていることを素直に喜ぶ', 'それがどんな種類の場所かを伝える', '行ったことがあるかを問いかける', 'いつか寄り道したくなるひとこと', '景色から、姿勢や目線の助言へつなげる', '旅の途中の気分で', '場所の名前を、ここまでの頑張りにつなげる'],
}

export class Angles {
  private left = new Map<string, string[]>()
  private last = new Map<string, string>()

  constructor(private random = Math.random) {}

  next(kind: Cue['kind']): string {
    let cards = this.left.get(kind) ?? []
    if (!cards.length) cards = [...ANGLES[kind]]
    // Nor the last of one round first in the next
    const open = cards.filter((c) => c !== this.last.get(kind))
    const card = open[Math.floor(this.random() * open.length)]!
    this.left.set(kind, cards.filter((c) => c !== card))
    this.last.set(kind, card)
    return card
  }
}

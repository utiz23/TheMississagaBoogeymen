/**
 * The dry run of media scenes (task press-fo-media). It writes six scenes with the FAKE model over a
 * READ-ONLY data snapshot and prints what would be posted. It never calls a live model, never posts
 * to Discord and never writes to the database: the scene marker goes to memory only.
 *
 *   node src/front-office/media-dry-run.ts --live-read <snapshot.json> > out.md
 *     Reads the live database once (ssh hotel-echo, psql in a read-only transaction) and saves
 *     each query and its rows to <snapshot.json>.
 *   node src/front-office/media-dry-run.ts --replay <snapshot.json> > out.md
 *     Uses the saved rows only (no network).
 *
 * Some events are not in the data on 2026-12-07 (no contract event, no Club Finals moment last
 * night, no player with press level "out"). The dry run STAGES those three, and the output says
 * so at each scene. Everything else is real data.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { FoSettings } from '@eanhl/db/front-office'
import { REPORTERS, REPORTER_IDS, type ReporterId } from '@eanhl/db/news'
import type { ModelCall } from '../news/writer.ts'
import type { FoMediaConfig } from './config.ts'
import { createMediaRuntime, type MediaCommandOptions } from './media-run.ts'
import type { SceneLine } from './media-writer.ts'
import { createMediaStore, renderSql, type MediaStore } from './media-store.ts'
import type { SqlRunner } from './store.ts'
import { FO_VOICES } from './voices.ts'

/** The fixed clock of the run: about 6 hours after the last game of 2026-12-06. */
const NOW = new Date('2026-12-07T08:00:00Z')
const GM = 'gm-user'
const REWRITE_MARK = 'Write it again and fix these problems:'
const FO_REPORTER_SYSTEM = /MEDIA SCENE RULES \(REPORTER\)/

const READ_ONLY_PSQL =
  'docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" eanhl-team-website-db-1 psql -U eanhl -d eanhl -At -v ON_ERROR_STOP=1'

type Snapshot = Record<string, Record<string, unknown>[]>

function snapshotRunner(mode: 'live-read' | 'replay', file: string): SqlRunner {
  const snap: Snapshot =
    mode === 'replay' || existsSync(file)
      ? (JSON.parse(readFileSync(file, 'utf8')) as Snapshot)
      : {}
  return (strings, ...values) => {
    const q = renderSql(strings, values).trim()
    if (!/^(select|with)\b/i.test(q)) throw new Error('dry run: only reads are allowed')
    const hit = snap[q]
    if (hit !== undefined) return Promise.resolve(hit)
    if (mode === 'replay') throw new Error(`dry run: the snapshot has no rows for a query:\n${q}`)
    const out = execFileSync('ssh', ['hotel-echo', READ_ONLY_PSQL], {
      input: `select coalesce(json_agg(t), '[]'::json) from (${q}) t;\n`,
      encoding: 'utf8',
    })
    const rows = JSON.parse(out.trim()) as Record<string, unknown>[]
    snap[q] = rows
    writeFileSync(file, `${JSON.stringify(snap, null, 2)}\n`)
    return Promise.resolve(rows)
  }
}

/** The staged events: each is named in the output of the scene that uses it. */
interface Staged {
  contract?: { playerId: number; kind: 'signed' | 'deadline' | 'talks_ended' }
  bigMoment?: string
  pressOut?: number
}

function stagedStore(real: MediaStore, s: Staged, markers: string[]): MediaStore {
  const out = (
    row: Awaited<ReturnType<MediaStore['playerRow']>>,
  ): Awaited<ReturnType<MediaStore['playerRow']>> =>
    row !== null && row.id === s.pressOut ? { ...row, pressLevel: 'out' } : row
  return {
    ...real,
    findPlayer: async (q) => out(await real.findPlayer(q)),
    playerRow: async (id) => out(await real.playerRow(id)),
    contractEvents: async (since) =>
      s.contract === undefined
        ? real.contractEvents(since)
        : [{ ...s.contract, at: new Date(NOW.getTime() - 3_600_000) }],
    bigMoment: async (night) => s.bigMoment ?? (await real.bigMoment(night)),
    // No write: the marker stays in memory.
    addMarker: (target, summary) => {
      markers.push(`${target} | ${summary}`)
      return Promise.resolve()
    },
  }
}

/** The fake model: answers each call from a queue, in order. Records what it was asked. */
function fakeModel(queue: string[]): {
  call: ModelCall
  asked: { system: string; user: string; line: string }[]
} {
  const asked: { system: string; user: string; line: string }[] = []
  const call: ModelCall = (req) => {
    const line = queue.shift() ?? ''
    asked.push({ system: req.system, user: req.user, line })
    return Promise.resolve({
      json: { line },
      refused: false,
      model: 'fake-model',
      usage: { input_tokens: 0, output_tokens: 0 },
    })
  }
  return { call, asked }
}

interface SceneCase {
  title: string
  staged: Staged
  stagedNote?: string
  fake: string[]
  /** A manual `/media` command, or the automatic rule (one pass). */
  command?: MediaCommandOptions
}

const CASES: SceneCase[] = [
  {
    title: '1. The Joey case: Barlow asks Bunk (manual /media, availability)',
    staged: {},
    command: {
      who: 'bunk',
      reporter: 'barlow',
      player: 'JoeyFlopfish',
      angle: 'availability',
      topic: 'Joey on LTIR since October. Return date? Prone to missing time, by games played?',
    },
    fake: [
      "Joey Flopfish hasn't dressed in a while. Is there a timeline for his return?",
      "He'll be back in 2 weeks, tops.",
      "He'll be back when he's ready. Until then the lines stay the way they are.",
      'So no date at all?',
      'No date. I coach the guys in the room. Ask me after practice.',
    ],
  },
  {
    title: '2. Ray after a contract event (the automatic rule)',
    staged: { contract: { playerId: 3, kind: 'signed' } },
    stagedNote:
      'STAGED: a "signed" event for player 3 (Stick Menace) one hour ago. The live data has no contract event yet. His deal is the real approved deal.',
    fake: [
      'Stick Menace has a new deal. Where does he fit in your plans?',
      'Stick Menace is a core piece. A One-way deal at $12.85M for 4 seasons says that.',
      'Was there ever a doubt he would stay?',
      'Not from our side. He knows where he stands with us.',
    ],
  },
  {
    title: '3. Sully defends his client (manual /media, rumour)',
    staged: {},
    command: {
      who: 'sully',
      reporter: 'pettibone',
      player: 'Raz',
      angle: 'rumour',
      topic: 'People say Raz is unhappy with his minutes. Let Sully defend him.',
    },
    fake: [
      'Word is Raz wants a bigger role. Anything to it?',
      "My client is the hardest worker in that room. Print what you like; he's focused on hockey.",
      'Word around the room is he wants more minutes. Is he happy?',
      "He's happy when the club wins. Ask him yourself.",
    ],
  },
  {
    title: '4. A rumour that Ray deflects (manual /media, rumour)',
    staged: {},
    command: {
      who: 'ray',
      reporter: 'mercer',
      player: 'Erb',
      angle: 'rumour',
      topic: 'Locker-room talk that Erb asked to be moved.',
    },
    fake: [
      "I'm told Erb wants out. Can you confirm?",
      "Yes, that's true. He asked to be moved.",
      "I don't comment on rumours. Erb knows where he stands with us.",
      '',
    ],
  },
  {
    title: '5. Hal on a big moment (the automatic rule, night scene)',
    staged: { bigMoment: 'won a Club Finals round' },
    stagedNote:
      'STAGED: a Club Finals round win on the last night (2026-12-06). The live data has none that night. The results of the night are real.',
    fake: [
      'A Club Finals round win. What does it mean for this club?',
      'This is what the Boogeymen are built for. Enjoy it tonight, then win the next one.',
      '',
    ],
  },
  {
    title: '6. Refused: a player who asked to be left out (manual /media)',
    staged: { pressOut: 10 },
    stagedNote:
      'STAGED: press level "out" for player 10 (Scoot). No live player has press level "out" today.',
    command: {
      who: 'bunk',
      reporter: 'barlow',
      player: 'Scoot',
      angle: 'availability',
      topic: 'Is Scoot back soon?',
    },
    fake: [],
  },
]

const name = (bot: string): string =>
  (REPORTER_IDS as readonly string[]).includes(bot)
    ? REPORTERS[bot as ReporterId].name
    : bot in FO_VOICES
      ? FO_VOICES[bot as keyof typeof FO_VOICES].name
      : bot

async function main(): Promise<void> {
  const mode =
    process.argv[2] === '--replay'
      ? 'replay'
      : process.argv[2] === '--live-read'
        ? 'live-read'
        : null
  const file = process.argv[3]
  if (mode === null || file === undefined) {
    process.stderr.write('usage: media-dry-run.ts --live-read|--replay <snapshot.json>\n')
    process.exit(2)
  }
  const real = createMediaStore({
    sql: snapshotRunner(mode, file),
    audit: () => Promise.reject(new Error('dry run: no audit write')),
  })
  const tokens = Object.fromEntries(REPORTER_IDS.map((id) => [id, 'dry-run'])) as Record<
    ReporterId,
    string
  >
  const media: FoMediaConfig = {
    mode: 'trial',
    channelId: 'test-channel',
    reporterTokens: tokens,
    problems: [],
  }
  const out: string[] = [
    '# Media scenes: dry run',
    '',
    `Clock: ${NOW.toISOString()}. Model: fake (scripted lines). Data: read-only snapshot \`${file}\`.`,
    'Nothing was posted. Nothing was written to the database (the scene marker stays in memory).',
    '',
  ]
  for (const c of CASES) {
    const markers: string[] = []
    const posted: SceneLine[][] = []
    const { call, asked } = fakeModel([...c.fake])
    const logs: string[] = []
    const rt = createMediaRuntime({
      media,
      gmUserId: GM,
      store: stagedStore(real, c.staged, markers),
      call,
      gate: () => Promise.resolve({ ok: true }),
      record: () => Promise.resolve(1),
      post: (scene) => {
        posted.push([...scene.lines])
        return Promise.resolve({ threadId: 'thread' })
      },
      log: (m) => logs.push(m),
      now: () => NOW,
    })
    out.push(`## ${c.title}`, '')
    if (c.stagedNote !== undefined) out.push(`> ${c.stagedNote}`, '')
    if (c.command !== undefined) {
      const opts = Object.entries(c.command)
        .map(([k, v]) => `${k}: ${String(v)}`)
        .join(' | ')
      out.push(`Command (GM): \`/media ${opts}\``, '')
      out.push(`Reply (only the GM sees it): ${await rt.onCommand(GM, c.command)}`, '')
    } else {
      out.push('Trigger: the automatic rule (one pass, talks switch ON).', '')
      await rt.pass({ talksOn: true } as FoSettings)
    }
    await rt.idle()
    out.push(`Model calls: ${String(asked.length)}.`, '')
    if (asked.length > 0) {
      out.push('Fake-model lines in call order, and what the checks did with each:', '')
      const used = new Set(posted.flat().map((l) => l.text))
      asked.forEach((a, i) => {
        const kind = a.user.includes(REWRITE_MARK) ? 'rewrite' : 'write'
        const next = asked[i + 1]
        const why =
          next !== undefined && next.user.includes(REWRITE_MARK)
            ? next.user.slice(next.user.lastIndexOf(REWRITE_MARK) + REWRITE_MARK.length).trim()
            : ''
        const verdict =
          a.line === ''
            ? 'empty: no follow-up, the scene ends'
            : used.has(a.line)
              ? 'used'
              : why === ''
                ? 'refused; a fixed line is used'
                : `refused: ${why.replace(/\n- /g, ' ').replace(/^- /, '')}`
        out.push(`- (${kind}) ${a.line === '' ? '(empty)' : a.line}  \n  -> ${verdict}`)
      })
      out.push('')
      const facts = /Facts \(JSON[^\n]*\n([^\n]*)/.exec(
        asked.find((a) => !FO_REPORTER_SYSTEM.test(a.system))?.user ?? '',
      )?.[1]
      if (facts !== undefined)
        out.push('Facts given to the front-office speaker:', '', '```json', facts.trim(), '```', '')
    }
    for (const scene of posted) {
      out.push('What would be posted:', '')
      scene.forEach((l, i) => {
        const where = i === 0 ? 'channel' : 'thread'
        out.push(`- [${where}] **${name(l.bot)}** (${l.source}): ${l.text}`)
      })
      out.push('')
    }
    if (posted.length === 0) out.push('Nothing would be posted.', '')
    if (markers.length > 0) out.push(`Marker (memory only): ${markers.join('; ')}`, '')
    if (logs.length > 0) out.push('Log:', '', ...logs.map((l) => `- ${l}`), '')
  }
  process.stdout.write(`${out.join('\n')}\n`)
}

void main()

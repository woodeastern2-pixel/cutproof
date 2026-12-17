import type {
  AspectRatio,
  CutStatus,
  ModelId,
  ProjectKind,
  ResolutionId,
} from './types'
import { SampleMedia, SAMPLE_MEDIA } from './sample-media.ts'

export type SampleCut = {
  title: string
  prompt: string
  negative_prompt: string
  model: ModelId
  resolution: ResolutionId
  duration_sec: number
  seed_label: string
  ref_label: string
  notes: string
  include_in_proof: boolean
  finalStatus: CutStatus
  defectNote?: string
  /** Draft that intentionally duplicates an earlier paid cut to demonstrate the guard. */
  allowDuplicate?: boolean
  /** Pre-recorded SHA-256 of a sample file in public/demo/. */
  media?: SampleMedia
}

export type SampleProject = {
  title: string
  client_name: string
  kind: ProjectKind
  aspect_ratio: AspectRatio
  budget_credits: number
  credit_usd_cents: number
  due_date: string
  proof_summary: string
  notes: string
  publish: boolean
  slug: string
  cuts: SampleCut[]
  /** Seeded client sign-offs, so the review history is visible on arrival. */
  reviews?: { cutIndex: number; reviewer_name: string; reviewer_org: string; status: 'approved' | 'revision_requested'; comment: string }[]
}

const CHAERIN_TURN_PROMPT =
  'Close medium shot, young woman in an oversized beige coat turns toward camera on a rooftop, wind lifts her hair, neon reflections catch in her eyes, expression shifts from surprise to resolve, 9:16 vertical, natural motion blur, consistent face and wardrobe.'

export const SAMPLE_PROJECTS: SampleProject[] = [
  {
    title: 'EP08 · Rooftop Reunion',
    client_name: 'Short drama · Studio slate',
    kind: 'short-drama',
    aspect_ratio: '9:16',
    budget_credits: 120,
    credit_usd_cents: 660,
    due_date: '2027-01-08',
    proof_summary:
      'Production record for Episode 08, a vertical AI short-drama sequence built from reference-locked shots and an alternate ending. Every paid generation, model choice, and approval is recorded below.',
    notes: 'Reference-locked to the Episode 07 character sheet. Keep 480p Seedance for cost control.',
    publish: true,
    slug: 'ep08-rooftop-reunion',
    reviews: [
      {
        cutIndex: 0,
        reviewer_name: 'Mina Park',
        reviewer_org: 'Lumen Reels',
        status: 'approved',
        comment: 'Opening and the turn are approved for the client cut. Keep the wardrobe lock on the close-up.',
      },
    ],
    cuts: [
      {
        title: 'Rooftop wide — dusk',
        prompt:
          'Cinematic vertical 9:16 rooftop at dusk, wet concrete reflecting neon signage, two figures facing each other at a distance, slow push-in, anamorphic flare, handheld micro-shake, 12 seconds.',
        negative_prompt: 'no extra hands, no text overlays, no warped architecture',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 12,
        seed_label: 'seed-8a21',
        ref_label: 'char-sheet-chaerin-v3 + rooftop-location-02',
        notes: 'Opening frame; keeps the location reference locked.',
        include_in_proof: true,
        finalStatus: 'approved',
        media: SAMPLE_MEDIA.cut01,
      },
      {
        title: 'Chaerin turns',
        prompt: CHAERIN_TURN_PROMPT,
        negative_prompt: 'no warped face, no extra limbs',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 12,
        seed_label: 'seed-8a22',
        ref_label: 'char-sheet-chaerin-v3',
        notes: 'Face and wardrobe continuity checked against Episode 07.',
        include_in_proof: true,
        finalStatus: 'approved',
        media: SAMPLE_MEDIA.cut02,
      },
      {
        title: 'The line — “You came back.”',
        prompt:
          'Tight close-up, same woman in a beige coat, lips part as she says a short line, subtle tears, shallow depth of field with city bokeh, locked-off camera, consistent face and wardrobe, 9:16 vertical.',
        negative_prompt: 'no lip-sync artifacts, no double eyebrows, no extra teeth',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 12,
        seed_label: 'seed-8a23',
        ref_label: 'char-sheet-chaerin-v3',
        notes: 'Awaiting review for mouth shapes and tear continuity.',
        include_in_proof: true,
        finalStatus: 'review',
        media: SAMPLE_MEDIA.cut03,
      },
      {
        title: 'Hands — phone reveal',
        prompt:
          'Insert close-up, both hands holding a phone with a cracked screen, rooftop wind, neon light across fingers, slow tilt up, 9:16 vertical, realistic anatomy, natural hand grip.',
        negative_prompt: 'no extra fingers, no hand passing through phone, no floating phone',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 12,
        seed_label: 'seed-8a24',
        ref_label: 'prop-phone-v1',
        notes: 'Physics defect at 00:07. Prompt tightened before retry.',
        include_in_proof: true,
        finalStatus: 'defect',
        defectNote: 'Right hand passes through the phone at 00:07. Regenerate with the tightened negative prompt.',
        media: SAMPLE_MEDIA.cut04,
      },
      {
        title: 'Alt — Chaerin turns (draft)',
        prompt: CHAERIN_TURN_PROMPT,
        negative_prompt: 'no warped face, no extra limbs',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 12,
        seed_label: 'seed-8a22',
        ref_label: 'char-sheet-chaerin-v3',
        notes: 'Kept as a draft. The guard blocks starting it because Cut 02 already spent 24 credits on this fingerprint.',
        include_in_proof: false,
        finalStatus: 'draft',
        allowDuplicate: true,
      },
      {
        title: 'Ending beat — stairwell door',
        prompt:
          'Wide shot, rooftop stairwell door slides open, warm elevator light cuts across the wet rooftop, a silhouette steps into frame, slow dolly out, 9:16 vertical, cinematic contrast.',
        negative_prompt: 'no distorted door frame, no extra people',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 12,
        seed_label: 'seed-8a25',
        ref_label: 'rooftop-location-02',
        notes: 'Planned ending beat. No credits committed yet.',
        include_in_proof: true,
        finalStatus: 'draft',
      },
    ],
  },
  {
    title: 'Webtoon Teaser · Ch.12',
    client_name: 'Eastern Wood Studio · Own IP',
    kind: 'webtoon',
    aspect_ratio: '4:5',
    budget_credits: 80,
    credit_usd_cents: 660,
    due_date: '2026-12-28',
    proof_summary:
      'Teaser panels for Chapter 12, focused on a rain-soaked umbrella scene. This proof is private until the chapter goes live.',
    notes: 'Private slate. Publish after the chapter premieres.',
    publish: false,
    slug: 'webtoon-ch12-umbrella',
    cuts: [
      {
        title: 'Umbrella tilt-up',
        prompt:
          'Vertical webtoon panel, low-angle tilt up from rain-soaked pavement to a clear umbrella catching neon reflections, a silhouette hand gripping the handle, cinematic rain streaks, 4:5 frame.',
        negative_prompt: 'no broken umbrella ribs, no text bubbles',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 9,
        seed_label: 'seed-12b01',
        ref_label: 'webtoon-panel-style-v2',
        notes: 'Approved for chapter teaser.',
        include_in_proof: true,
        finalStatus: 'approved',
      },
      {
        title: 'Split panel — rain',
        prompt:
          'Split webtoon panel, close-up of rain hitting a puddle beside a pair of sneakers, then the same rain dripping from an umbrella edge, moody teal and amber palette, clean line art, 4:5.',
        negative_prompt: 'no inconsistent shoe design, no watermark',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 9,
        seed_label: 'seed-12b02',
        ref_label: 'webtoon-panel-style-v2',
        notes: 'Approved for chapter teaser.',
        include_in_proof: true,
        finalStatus: 'approved',
      },
    ],
  },
]

/**
 * The no-sign-in judge sandbox: one realistic four-cut vertical short-drama
 * episode. It is deliberately shaped so a first-time visitor can test every
 * claim in under a minute:
 *
 *   Cut 01–02  approved, with the real SHA-256 of a downloadable sample frame
 *   Cut 03     in review, with a sample MP4 whose digest is also recorded
 *   Cut 04     a draft that duplicates Cut 02's generation fingerprint, so the
 *              duplicate guard is visibly blocking on arrival
 *
 * Budget is 120 credits with 72 committed, so a new 12s 480p cut (24 cr) lands
 * exactly on the cap while a 1080p cut (60 cr) is refused — the cost guard has
 * something to show without any setup.
 */
export const JUDGE_SANDBOX: SampleProject = {
  title: 'Judge Demo · EP08 Rooftop (4 cuts)',
  client_name: 'CutProof sandbox · no account',
  kind: 'short-drama',
  aspect_ratio: '9:16',
  budget_credits: 120,
  credit_usd_cents: 660,
  due_date: '2027-01-08',
  proof_summary:
    'Interactive sandbox for the AWS Amplify Your Ideas judges: a four-cut vertical short-drama episode with delivered frames and a clip, a duplicate draft, a live client sign-off, and a verifiable SHA-256 chain. Nothing here is stored on a server — it runs in this browser tab.',
  notes: 'Reset the sandbox from the banner at any time. Sample media lives in /demo/.',
  publish: true,
  slug: 'judge-demo',
  reviews: [
    {
      cutIndex: 0,
      reviewer_name: 'Mina Park',
      reviewer_org: 'Lumen Reels',
      status: 'approved',
      comment: 'Opening frame approved. The turn is approved too — keep the wardrobe lock for the close-up.',
    },
  ],
  cuts: [
    {
      title: 'Rooftop wide — dusk',
      prompt:
        'Cinematic vertical 9:16 rooftop at dusk, wet concrete reflecting neon signage, two figures facing each other at a distance, slow push-in, anamorphic flare, handheld micro-shake, 12 seconds.',
      negative_prompt: 'no extra hands, no text overlays, no warped architecture',
      model: 'seedance-2.5-flash',
      resolution: '480p',
      duration_sec: 12,
      seed_label: 'seed-8a21',
      ref_label: 'char-sheet-chaerin-v3 + rooftop-location-02',
      notes: 'Opening frame; keeps the location reference locked.',
      include_in_proof: true,
      finalStatus: 'approved',
      media: SAMPLE_MEDIA.cut01,
    },
    {
      title: 'Chaerin turns',
      prompt: CHAERIN_TURN_PROMPT,
      negative_prompt: 'no warped face, no extra limbs',
      model: 'seedance-2.5-flash',
      resolution: '480p',
      duration_sec: 12,
      seed_label: 'seed-8a22',
      ref_label: 'char-sheet-chaerin-v3',
      notes: 'Face and wardrobe continuity checked against Episode 07.',
      include_in_proof: true,
      finalStatus: 'approved',
      media: SAMPLE_MEDIA.cut02,
    },
    {
      title: 'Hands — phone reveal',
      prompt:
        'Insert close-up, both hands holding a phone with a cracked screen, rooftop wind, neon light across fingers, slow tilt up, 9:16 vertical, realistic anatomy, natural hand grip.',
      negative_prompt: 'no extra fingers, no hand passing through phone, no floating phone',
      model: 'seedance-2.5-flash',
      resolution: '480p',
      duration_sec: 12,
      seed_label: 'seed-8a24',
      ref_label: 'prop-phone-v1',
      notes: 'Delivered clip attached; waiting on client review of the hand physics.',
      include_in_proof: true,
      finalStatus: 'review',
      media: SAMPLE_MEDIA.cut04,
    },
    {
      title: 'Alt — Chaerin turns (draft)',
      prompt: CHAERIN_TURN_PROMPT,
      negative_prompt: 'no warped face, no extra limbs',
      model: 'seedance-2.5-flash',
      resolution: '480p',
      duration_sec: 12,
      seed_label: 'seed-8a22',
      ref_label: 'char-sheet-chaerin-v3',
      notes: 'Kept as an alternate. The guard blocks starting it because Cut 02 already spent 24 credits on this fingerprint.',
      include_in_proof: false,
      finalStatus: 'draft',
      allowDuplicate: true,
    },
  ],
}

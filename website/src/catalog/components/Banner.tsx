import { Banner, Button, Led } from '../../../../src/react/index.js'
import type { CatalogEntry } from '../types.js'

const entry: CatalogEntry = {
  name: 'Banner',
  summary: 'A status line in the content, beside what it qualifies, for as long as it is true: “Last read at 9:12. Trying again”.',
  wide: true,
  states: {
    rest: {
      examples: [
        { caption: 'Info: something to know about what is below', view: () => <Banner>Readings are from the garage sensor, every five minutes.</Banner> },
        { caption: 'Warn: what is below may be out of date', view: () => <Banner tone="warn">Last read at 9:12.</Banner> },
        {
          caption: 'Bad, with what to do about it',
          view: () => <Banner tone="bad" action={<Button size="small">Try again</Button>}>Couldn’t reach the cellar sensor. Check that it is switched on.</Banner>,
        },
      ],
    },
    empty: { none: 'A banner always says something. When nothing needs saying, it isn’t there.' },
    disabled: { none: 'A banner isn’t a control. Its action, a Button, is disabled as any button is.' },
    loading: {
      note: 'While something is being done about it, busy shows the spinner’s ring after the words. The words say what; the ring isn’t read.',
      examples: [{ caption: 'Busy', view: () => <Banner tone="warn" busy>Last read at 9:12. Trying again</Banner> }],
    },
    error: {
      note: 'Bad is read out at once (assertive); info and warn wait their turn (polite). All three are the same status, so a change of tone is read too.',
      examples: [
        { caption: 'Bad', view: () => <Banner tone="bad">Couldn’t read the sensor since 9:12.</Banner> },
        {
          caption: 'Bad, with nothing trying again can fix: no Try again, and what to do instead',
          view: () => <Banner tone="bad">The sensor’s key was refused. Add a new key in Settings.</Banner>,
        },
      ],
    },
    'long-text': {
      note: 'The words wrap and stay within the measure; short of room, the action goes under them.',
      examples: [
        {
          caption: 'Long words and an action',
          view: () => (
            <Banner tone="warn" action={<Button size="small">Try again</Button>}>
              Last read at 9:12. The garage, kitchen and garden readings below may be out of date until the hub answers again, which it usually does within a few minutes.
            </Banner>
          ),
        },
      ],
    },
    rtl: {
      examples: [
        { caption: 'Warn, busy', view: () => <div dir="rtl"><Banner tone="warn" busy>آخر قراءة في 9:12. نحاول مرة أخرى</Banner></div> },
        { caption: 'Bad, with an action', view: () => <div dir="rtl"><Banner tone="bad" action={<Button size="small">حاول مرة أخرى</Button>}>تعذرت قراءة الحساس.</Banner></div> },
      ],
    },
    focus: {
      note: 'A banner takes no focus of its own. Its action is a Button, with the Button’s ring.',
      examples: [{ caption: 'Its action', view: () => <Banner tone="bad" action={<Button size="small">Try again</Button>}>Couldn’t read the sensor.</Banner> }],
    },
  },
  hig: [
    { section: '7. Feedback and interruption', anchor: '7-feedback-and-interruption', rule: 'A status that stays true while something is on screen goes beside it in a Banner, not in a toast, which goes away, nor in a lamp alone.' },
    { section: 'Colour', anchor: 'colour', rule: 'Never use colour alone: each tone has its mark, and its words say what is wrong.' },
    { section: 'Writing', anchor: 'writing', rule: 'Errors say what went wrong and what to do next. No apologies, no blame, no codes on their own.' },
  ],
  doDont: [
    {
      why: 'Data that may be old says so in words beside it, not with a lamp alone.',
      do: { caption: 'A banner', view: () => <Banner tone="warn" busy>Last read at 9:12. Trying again</Banner> },
      dont: { caption: 'A lamp with nothing to say what it means', view: () => <Led color="amber" /> },
    },
  ],
}

export default entry

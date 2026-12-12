import { describe, expect, it } from 'vitest'
import { extractMediaFilenames } from './mediaRefs'
import type { Card, Note } from '../db/schema'
import {
  htmlToPlainText,
  renderCardContent,
  rewriteMediaUrls,
  stripLeadingRule,
  stripRepeatedFront,
} from './cardRender'

function makeNote(): Note {
  return {
    id: 'note1',
    noteType: 'Basic',
    fields: { Front: 'extent', Back: 'ある程度' },
    fieldOrder: ['Front', 'Back'],
    tags: [],
  }
}

function makeCard(front: string, back: string): Card {
  return {
    id: 'card1',
    noteId: 'note1',
    deckId: 'deck1',
    active: 1,
    sortOrder: 0,
    templateOrd: 0,
    cardType: 'basic',
    front,
    back,
    state: 'new',
    due: 0,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    learningSteps: 0,
    lastReview: undefined,
  }
}

describe('stripRepeatedFront', () => {
  it('drops a leading copy of the question', () => {
    const front = '<div>extent</div>\n<div class="phrase">increase to some extent</div>'
    const back = `${front}\n\n<hr id=answer>\n\n<div>ある程度まで増える</div>`
    expect(stripRepeatedFront(front, back)).toBe(
      '\n\n<hr id=answer>\n\n<div>ある程度まで増える</div>',
    )
  })

  it('ignores whitespace differences introduced by templates', () => {
    const front = '<div>extent</div>'
    const back = '<div>  extent  </div><div>answer</div>'
    expect(stripRepeatedFront(front, back)).toBe('<div>answer</div>')
  })

  it('keeps answers that merely start with similar markup', () => {
    const front = '<div>extent</div>'
    const back = '<div>extentional</div>'
    expect(stripRepeatedFront(front, back)).toBe(back)
  })

  it('preserves a word or phrase that starts with the front text', () => {
    expect(stripRepeatedFront('go', 'goes')).toBe('goes')
    expect(stripRepeatedFront('go', 'go home')).toBe('go home')
  })

  it('keeps an answer that is only the question', () => {
    const front = '<div>extent</div>'
    expect(stripRepeatedFront(front, '<div>extent</div>')).toBe('<div>extent</div>')
  })
})

describe('stripLeadingRule', () => {
  it('removes the template answer rule so only one divider shows', () => {
    expect(stripLeadingRule('\n<hr id=answer>\n<div>答え</div>')).toBe(
      '<div>答え</div>',
    )
    expect(stripLeadingRule('<br><hr><br><hr/><div>答え</div>')).toBe('<div>答え</div>')
  })

  it('leaves rules that separate answer content alone', () => {
    expect(stripLeadingRule('<div>答え</div><hr><div>補足</div>')).toBe(
      '<div>答え</div><hr><div>補足</div>',
    )
  })
})

describe('htmlToPlainText', () => {
  it('strips markup and collapses whitespace', () => {
    expect(htmlToPlainText('<div>ubi&nbsp;<b>quitous</b></div>')).toBe('ubi quitous')
  })
})

describe('renderCardContent', () => {
  it('uses the original ordinal for sparse clozes, including existing imports', () => {
    const note = {
      ...makeNote(),
      fields: { Text: '{{c2::Tokyo}} / {{c3::Osaka}}', 'Back Extra': '' },
      fieldOrder: ['Text', 'Back Extra'],
    }
    const card: Card = {
      ...makeCard('', ''), front: undefined, back: undefined,
      cardType: 'cloze', templateOrd: 1, clozeIndex: 3,
    }
    const first = renderCardContent(card, note, '')
    expect(first.frontHtml).toBe('[...] / Osaka')
    expect(first.backHtml).toBe('<span class="cloze-answer">Tokyo</span> / Osaka')
    note.fields['Back Extra'] = '都市名'
    const second = renderCardContent({ ...card, templateOrd: 2 }, note, '')
    expect(second.frontHtml).toBe('Tokyo / [...]')
    expect(second.backHtml).toContain('<div class="extra">都市名</div>')
  })

  it('shows the answer once for cards imported with FrontSide baked in', () => {
    const card = makeCard('extent', 'extent<hr id=answer>ある程度まで増える')
    const rendered = renderCardContent(card, makeNote(), '英語::ターゲット')
    expect(rendered.frontHtml).toBe('extent')
    expect(rendered.backHtml).toBe('ある程度まで増える')
    expect(rendered.deckPathParts).toEqual(['英語', 'ターゲット'])
  })

  it('keeps front and back [sound:] tags separate for autoplay', () => {
    const card = makeCard(
      'extent[sound:front.mp3]',
      'extent[sound:front.mp3]<hr id=answer>ある程度[sound:back.mp3]',
    )
    const rendered = renderCardContent(card, makeNote(), '英語')
    expect(rendered.frontHtml).toBe('extent')
    expect(rendered.backHtml).toBe('ある程度')
    expect(rendered.frontSounds).toEqual(['front.mp3'])
    expect(rendered.backSounds).toEqual(['back.mp3'])
  })
})

describe('answer integrity', () => {
  it('keeps meaningful plain text prefixes even with spaces', () => {
    expect(stripRepeatedFront('a', 'apple')).toBe('apple')
    expect(stripRepeatedFront('東京', '東京都')).toBe('東京都')
    expect(stripRepeatedFront('New', 'New York')).toBe('New York')
  })

  it('keeps forward and reverse cards distinct without imported templates', () => {
    const card: Card = {
      ...makeCard('', ''),
      front: undefined,
      back: undefined,
      cardType: 'basic-reverse',
    }
    expect(renderCardContent(card, makeNote(), '').frontHtml).toBe('extent')
    card.templateOrd = 1
    expect(renderCardContent(card, makeNote(), '').frontHtml).toBe('ある程度')
  })

  it('resolves encoded and unquoted local images', () => {
    const html = '<img src=one%20two.png>'
    expect(extractMediaFilenames(html)).toContain('one two.png')
    const urls = new Map([['one two.png', 'blob:picture']])
    expect(rewriteMediaUrls(html, urls)).toBe('<img src="blob:picture">')
  })
})

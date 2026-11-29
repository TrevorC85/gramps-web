// Collins: adopted, step, foster and birth lines (relation colour,
// confidence width, legend, badge) in the descendant, hourglass and
// relationship charts, with the code of the ancestor tree's link lines
import {describe, it, expect} from 'vitest'
import {FamilyGraph} from '../../src/charts/model/FamilyGraph.js'
import {
  layoutDescendants,
  layoutHourglass,
  treeLayoutDefaults,
} from '../../src/charts/layout/treeLayout.js'
import {allChildLinks} from '../../src/charts/util.js'
import {TreeChart} from '../../src/charts/TreeChart.js'
import {RelationshipChart} from '../../src/charts/RelationshipChart.js'
import {layoutRelationships} from '../../src/charts/layout/relationshipLayout.js'
import {chartSvgDocument} from '../../src/charts/svgExport.js'
import {
  familyLinkStyle,
  familyLinkTitle,
  levelWidths,
  relationColor,
} from '../../src/charts/linkStyle.js'
import {lanePoints, withLanes} from '../../src/charts/linkLanes.js'

const {boxWidth, boxHeight} = treeLayoutDefaults

// ------------------------------------------------------------- fixtures

const ref = (child, frel = 'Birth', mrel = 'Birth') => ({
  ref: child,
  frel,
  mrel,
})
const fam = (handle, father, mother, children, gid = handle) => ({
  handle,
  gramps_id: gid,
  father_handle: father,
  mother_handle: mother,
  child_ref_list: children,
})
const person = (handle, parentFamilies = [], families = []) => ({
  handle,
  gramps_id: `I_${handle}`,
  profile: {
    gramps_id: `I_${handle}`,
    name_given: handle,
    name_surname: 'Synthtest',
    sex: 'U',
  },
  extended: {
    primary_parent_family: parentFamilies[0] ?? {},
    parent_families: parentFamilies.slice(1),
    families,
  },
})

// P has two families. In fP1 (with W1): B1 a birth child, A1 adopted by
// both, S1 a stepchild of P. In fP2 (with W2): X1 a foster child, U1 of
// unknown relation, and B1 again (P's birth child, W2's stepchild). A1 was
// born to BIO1 and BIO2 (fBio) and has Q (birth) and R (foster) with Z.
const fP1 = fam(
  'fP1',
  'P',
  'W1',
  [ref('B1'), ref('A1', 'Adopted', 'Adopted'), ref('S1', 'Stepchild', 'Birth')],
  'F0001'
)
const fP2 = fam(
  'fP2',
  'P',
  'W2',
  [
    ref('X1', 'Foster', 'Foster'),
    ref('U1', 'Unknown', 'Unknown'),
    ref('B1', 'Birth', 'Stepchild'),
  ],
  'F0002'
)
const fBio = fam('fBio', 'BIO1', 'BIO2', [ref('A1')], 'F0003')
const fA1 = fam('fA1', 'A1', 'Z', [ref('Q'), ref('R', 'Foster', 'Foster')])
const graph = new FamilyGraph([
  person('P', [], [fP1, fP2]),
  person('W1', [], [fP1]),
  person('W2', [], [fP2]),
  person('B1', [fP1, fP2]),
  person('A1', [fP1, fBio], [fA1]),
  person('S1', [fP1]),
  person('X1', [fP2]),
  person('U1', [fP2]),
  person('BIO1', [], [fBio]),
  person('BIO2', [], [fBio]),
  person('Z', [], [fA1]),
  person('Q', [fA1]),
  person('R', [fA1]),
])
const conf = (level, source = 'citation', label = '') => ({
  level,
  source,
  label,
})
const info = new Map([
  ['fP1:B1', {father: conf(4), mother: conf(4)}],
  ['fP1:A1', {father: conf(3), mother: conf(2, 'note', 'probable')}],
  ['fP1:S1', {father: conf(1), mother: conf(1)}],
  ['fP2:X1', {father: conf(2), mother: conf(2)}],
  ['fP2:B1', {father: conf(3), mother: conf(0)}],
  ['fBio:A1', {father: conf(4), mother: conf(4)}],
])

const descendantsOf = (handle, vertical = false, depth = 3) =>
  layoutDescendants(graph, handle, {
    depth,
    allParents: true,
    linkInfo: info,
    vertical,
    gapX: 70,
  })

// ---------------------------------------------------------- child links

describe('allChildLinks', () => {
  const links = allChildLinks(graph, 'P', info)

  it('lists the children of all families with their relation to the parent', () => {
    expect(links.map(l => [l.handle, l.relation])).toEqual([
      ['B1', 'Birth'],
      ['A1', 'Adopted'],
      ['S1', 'Stepchild'],
      ['X1', 'Foster'],
      ['U1', 'Unknown'],
    ])
    expect(links.every(l => l.role === 'father')).toBe(true)
  })

  it('takes the confidence of the parent’s side of the child reference', () => {
    const a1 = links.find(l => l.handle === 'A1')
    expect([a1.level, a1.confSource, a1.family, a1.child]).toEqual([
      3,
      'citation',
      'fP1',
      'A1',
    ])
    const fromMother = allChildLinks(graph, 'W1', info).find(
      l => l.handle === 'A1'
    )
    expect([fromMother.role, fromMother.level, fromMother.label]).toEqual([
      'mother',
      2,
      'probable',
    ])
    expect(links.find(l => l.handle === 'U1').level).toBeNull()
  })

  it('gives a child in two families of the parent one link, with the other in `others`', () => {
    const b1 = links.find(l => l.handle === 'B1')
    expect(b1.family).toBe('fP1')
    expect(b1.others.map(o => [o.family, o.relation, o.level])).toEqual([
      ['fP2', 'Birth', 3],
    ])
    expect(b1.more).toEqual([])
  })

  it('lists the child’s parent families that are not shown, such as birth parents', () => {
    const a1 = links.find(l => l.handle === 'A1')
    expect(a1.more).toEqual([
      {family: 'fBio', grampsId: 'F0003', frel: 'Birth', mrel: 'Birth'},
    ])
    // Index and count among the child's parent families, for hover text
    expect([a1.familyIndex, a1.nFamilies]).toEqual([0, 2])
  })
})

// ------------------------------------------------------------- layouts

describe.each([false, true])(
  'styled descendant layout (vertical: %s)',
  vertical => {
    const layout = descendantsOf('P', vertical)
    const root = layout.nodes.find(n => n.generation === 0)

    it('styles every link with its relation and confidence', () => {
      expect(layout.styledLinks).toBe(true)
      const fromP = layout.links.filter(l => l.source.handle === 'P')
      expect(fromP.map(l => [l.target.handle, l.meta.relation])).toEqual([
        ['B1', 'Birth'],
        ['A1', 'Adopted'],
        ['S1', 'Stepchild'],
        ['X1', 'Foster'],
        ['U1', 'Unknown'],
      ])
      const toR = layout.links.find(l => l.target.handle === 'R')
      expect(toR.meta.relation).toBe('Foster')
      expect(toR.source.handle).toBe('A1')
    })

    it('puts a badge on a child whose birth parents are not shown', () => {
      const a1 = layout.nodes.find(n => n.handle === 'A1')
      expect(a1.moreFamilies.map(f => f.grampsId)).toEqual(['F0003'])
      expect(
        layout.nodes.find(n => n.handle === 'B1').moreFamilies
      ).toBeUndefined()
    })

    it('has the legend away from the descendants, inside the bounds', () => {
      const {legend, bounds} = layout
      expect(legend.relations).toEqual([
        'Birth',
        'Adopted',
        'Stepchild',
        'Foster',
        'Unknown',
      ])
      if (vertical) {
        expect(legend.y + legend.height).toBeLessThan(root.y - boxHeight / 2)
      } else {
        expect(legend.x).toBeGreaterThan(root.x + boxWidth / 2)
      }
      expect(bounds.xMin).toBeLessThanOrEqual(legend.x)
      expect(bounds.xMax).toBeGreaterThanOrEqual(legend.x + legend.width)
      expect(bounds.yMin).toBeLessThanOrEqual(legend.y)
      expect(bounds.yMax).toBeGreaterThanOrEqual(legend.y + legend.height)
    })
  }
)

describe('standard descendant layout (setting off)', () => {
  it('has no link style, legend or badges', () => {
    const layout = layoutDescendants(graph, 'P', {depth: 3})
    expect(layout.styledLinks).toBeUndefined()
    expect(layout.legend).toBeUndefined()
    expect(layout.nodes.some(n => n.moreFamilies)).toBe(false)
    expect(layout.links.some(l => l.meta)).toBe(false)
  })
})

describe.each([false, true])(
  'styled hourglass layout (vertical: %s)',
  vertical => {
    const layout = layoutHourglass(graph, 'A1', {
      ancestorDepth: 2,
      descendantDepth: 2,
      allParents: true,
      linkInfo: info,
      vertical,
      gapX: 70,
    })
    const root = layout.nodes.find(n => n.generation === 0)

    it('shows the birth and the adoptive parents and the children, styled', () => {
      const up = layout.links.filter(l => l.target.generation > 0)
      expect(up.map(l => [l.target.handle, l.meta.relation])).toEqual([
        ['BIO1', 'Birth'],
        ['BIO2', 'Birth'],
        ['P', 'Adopted'],
        ['W1', 'Adopted'],
      ])
      const down = layout.links.filter(l => l.target.generation < 0)
      expect(down.map(l => [l.target.handle, l.meta.relation])).toEqual([
        ['Q', 'Birth'],
        ['R', 'Foster'],
      ])
      // No badge on the root person: both parent families are drawn
      expect(root.moreFamilies).toBeUndefined()
    })

    it('gives the links to each side of the root person their own slots', () => {
      const drawn = withLanes(layout.links, vertical, {boxWidth, boxHeight})
      const fromRoot = drawn.filter(l => l.source === root)
      const offsets = side =>
        fromRoot
          .filter(l => Math.sign(l.target.generation) === side)
          .map(l => l.sourceOffset)
          .sort((a, b) => a - b)
      expect(offsets(1)).toEqual([-13.5, -4.5, 4.5, 13.5])
      expect(offsets(-1)).toEqual([-4.5, 4.5])
    })

    it('has the legend across the generations, beyond all people and lines', () => {
      const {legend} = layout
      const people = layout.nodes
      if (vertical) {
        const right = Math.max(...people.map(n => n.x + boxWidth / 2))
        expect(legend.x).toBeGreaterThan(right)
        expect(legend.y).toBeCloseTo(root.y - legend.height / 2)
      } else {
        const bottom = Math.max(...people.map(n => n.y + boxHeight / 2))
        expect(legend.y).toBeGreaterThan(bottom)
        expect(legend.x).toBeCloseTo(root.x - legend.width / 2)
      }
    })
  }
)

describe('lanes of a large family', () => {
  const children = Array.from({length: 14}, (_, i) => `K${i}`)
  const big = fam(
    'fBig',
    'M0',
    'M1',
    children.map((c, i) => ref(c, i % 3 ? 'Birth' : 'Adopted'))
  )
  const bigGraph = new FamilyGraph([
    person('M0', [], [big]),
    person('M1', [], [big]),
    ...children.map(c => person(c, [big])),
  ])

  it.each([false, true])(
    'keeps slots on the card and lanes between the cards (vertical: %s)',
    vertical => {
      const layout = layoutDescendants(bigGraph, 'M0', {
        depth: 2,
        allParents: true,
        linkInfo: new Map(),
        vertical,
        gapX: 70,
      })
      const span = vertical ? boxWidth : boxHeight
      const drawn = withLanes(layout.links, vertical, {boxWidth, boxHeight})
      expect(drawn).toHaveLength(14)
      for (const link of drawn) {
        expect(Math.abs(link.sourceOffset)).toBeLessThanOrEqual(span / 2 - 16)
        const points = lanePoints(
          [
            [link.source.x, link.source.y],
            [link.target.x, link.target.y],
          ],
          link,
          {boxWidth, boxHeight}
        )
        // The turn lies between the parent's and the child's cards
        const along = p => (vertical ? p[1] : p[0])
        const turn = along(points[1])
        const [a, b] = [along(points[0]), along(points[3])].sort(
          (x, y) => x - y
        )
        expect(turn).toBeGreaterThan(a)
        expect(turn).toBeLessThan(b)
      }
      // Distinct slots: no two links leave the card at the same place
      expect(new Set(drawn.map(l => l.sourceOffset.toFixed(3))).size).toBe(14)
    }
  )
})

// --------------------------------------------------------------- drawing

describe('TreeChart with a styled descendant layout', () => {
  const chart = new TreeChart()
  chart.update(descendantsOf('P'), {bboxWidth: 800, bboxHeight: 600})
  const svg = chart.node
  const paths = [...svg.querySelectorAll('path.link')]

  it('draws every link with its colour, width and hover text', () => {
    // P: 5 children; A1: 2 children
    expect(paths).toHaveLength(7)
    const adopted = paths.find(
      p => p.getAttribute('data-relation') === 'Adopted'
    )
    expect(adopted.getAttribute('stroke')).toBe('#0072B2')
    expect(Number(adopted.getAttribute('stroke-width'))).toBe(levelWidths[3])
    expect(adopted.querySelector('title').textContent).toContain(
      'Adopted — Father (1st parent family)'
    )
    const step = paths.find(
      p => p.getAttribute('data-relation') === 'Stepchild'
    )
    expect(step.getAttribute('stroke')).toBe('#E69F00')
    const foster = paths.filter(
      p => p.getAttribute('data-relation') === 'Foster'
    )
    expect(foster.map(p => p.getAttribute('stroke'))).toEqual([
      '#009E73',
      '#009E73',
    ])
    const unknown = paths.find(
      p => p.getAttribute('data-relation') === 'Unknown'
    )
    expect(unknown.getAttribute('stroke')).toBe('#a3a3a3')
    expect(unknown.getAttribute('stroke-dasharray')).toBe('6 4')
    const both = paths.find(p => p.getAttribute('data-families'))
    expect(both.querySelector('title').textContent).toContain(
      'Also: Birth — 2nd parent family, High (3/4), citation'
    )
  })

  it('draws the legend and the badge for the birth family not shown', () => {
    const legend = svg.querySelector('.link-legend')
    expect(legend.getAttribute('display')).toBeNull()
    expect(legend.textContent).toContain('Adopted')
    const badges = [...svg.querySelectorAll('.more-families')]
    expect(badges).toHaveLength(1)
    expect(badges[0].textContent).toContain('+1 family')
    expect(badges[0].querySelector('title').textContent).toContain(
      'F0003: father Birth, mother Birth'
    )
  })

  it('includes the legend in SVG downloads', async () => {
    const content = await chartSvgDocument(TreeChart, descendantsOf('P'), {})
    expect(content).toContain('Relationship (line colour)')
    expect(content).toContain('stroke="#0072B2"')
  })
})

// ---------------------------------------------------- relationship chart

describe('familyLinkStyle', () => {
  const link = {
    family: 'fX',
    child: 'C',
    roles: ['father', 'mother'],
    frel: 'Adopted',
    mrel: 'Stepchild',
    relation: 'Adopted',
  }
  const linkInfo = new Map([
    ['fX:C', {father: conf(3), mother: conf(1, 'note', 'possible')}],
  ])

  it('takes the confidence of the parent whose relation the line shows', () => {
    const style = familyLinkStyle(link, linkInfo)
    expect([style.relation, style.role, style.level]).toEqual([
      'Adopted',
      'father',
      3,
    ])
    expect(style.parents.map(p => [p.role, p.relation, p.level])).toEqual([
      ['father', 'Adopted', 3],
      ['mother', 'Stepchild', 1],
    ])
  })

  it('has hover text for each parent', () => {
    const title = familyLinkTitle(familyLinkStyle(link, linkInfo))
    expect(title).toBe(
      'Father: Adopted — Confidence: High (3/4), citation\n' +
        'Mother: Stepchild — Confidence: Low (1/4), confidence note “possible”'
    )
  })

  it('has no confidence without link info', () => {
    const style = familyLinkStyle(link, new Map())
    expect(style.level).toBeNull()
    expect(familyLinkTitle(style)).toContain('Confidence: none')
  })
})

describe('RelationshipChart with the link style', async () => {
  // R is the birth child of F and M and the adopted child of A1 and A2
  const fFM = fam('fFM', 'F', 'M', [ref('R')])
  const fA = fam('fA', 'A1', 'A2', [ref('R', 'Adopted', 'Adopted')])
  const fRT = fam('fRT', 'R', 'T', [ref('L'), ref('K', 'Foster', 'Birth')])
  const relGraph = new FamilyGraph([
    person('R', [fFM, fA], [fRT]),
    person('F', [], [fFM]),
    person('M', [], [fFM]),
    person('A1', [], [fA]),
    person('A2', [], [fA]),
    person('T', [], [fRT]),
    person('L', [fRT]),
    person('K', [fRT]),
  ])
  const layout = await layoutRelationships(relGraph, 'R')
  const linkInfo = new Map([
    ['fFM:R', {father: conf(4), mother: conf(4)}],
    ['fA:R', {father: conf(2), mother: conf(2)}],
  ])
  const size = {bboxWidth: 1600, bboxHeight: 1200}

  it('gives each child link the family, child and parent roles', () => {
    const toR = layout.links.filter(l => l.child === 'R')
    expect(toR.map(l => [l.family, l.relation, l.roles])).toEqual(
      expect.arrayContaining([
        ['fFM', 'Birth', ['father', 'mother']],
        ['fA', 'Adopted', ['father', 'mother']],
      ])
    )
  })

  it('colours and widens the links, with hover text and a legend', () => {
    const chart = new RelationshipChart()
    chart.update(layout, {...size, linkStyle: linkInfo})
    const paths = [...chart.node.querySelectorAll('path.link')]
    const adopted = paths.find(
      p =>
        p.getAttribute('data-relation') === 'Adopted' &&
        p.getAttribute('data-level') === '2'
    )
    expect(adopted.getAttribute('stroke')).toBe('#0072B2')
    expect(Number(adopted.getAttribute('stroke-width'))).toBe(levelWidths[2])
    expect(adopted.querySelector('title').textContent).toContain(
      'Father: Adopted — Confidence: Normal (2/4)'
    )
    const foster = paths.find(p => p.getAttribute('data-relation') === 'Foster')
    expect(foster.getAttribute('stroke')).toBe('#009E73')
    expect(foster.getAttribute('stroke-dasharray')).toBe('6 4')
    const legend = chart.node.querySelector('.link-legend')
    expect(legend.getAttribute('display')).toBeNull()
    expect(legend.textContent).toContain('Foster')
    expect(legend.textContent).toContain('Very High (4)')
    expect(legend.textContent).toContain('Normal (2)')
  })

  it('is unchanged without the link style', () => {
    const chart = new RelationshipChart()
    chart.update(layout, size)
    const paths = [...chart.node.querySelectorAll('path.link')]
    expect(paths.some(p => p.getAttribute('data-relation'))).toBe(false)
    expect(paths.some(p => p.querySelector('title'))).toBe(false)
    expect(paths.some(p => p.getAttribute('stroke-dasharray') === '6 4')).toBe(
      true
    )
    expect(
      chart.node.querySelector('.link-legend').getAttribute('display')
    ).toBe('none')
  })

  it('includes the legend in SVG downloads, with opaque colours', async () => {
    const content = await chartSvgDocument(RelationshipChart, layout, {
      linkStyle: linkInfo,
    })
    expect(content).toContain('Relationship (line colour)')
    expect(content).toContain(`stroke="${relationColor('Adopted')}"`)
  })
})

// --------------------------------------------------------- chart requests

describe('chart requests with the link style', async () => {
  const {chartDefinitions, chartSettingValues} = await import(
    '../../src/views/treeChartDefinitions.js'
  )

  it.each(['descendant', 'hourglass', 'relationship'])(
    'is on by default in the %s chart',
    name => {
      expect(chartSettingValues(chartDefinitions[name], {}).linkStyle).toBe(
        'on'
      )
    }
  )

  it('follows all parent families in the descendant and hourglass charts', () => {
    for (const name of ['descendant', 'hourglass']) {
      const {request} = chartDefinitions[name]
      const on = request(
        'I1',
        {ancestors: 2, descendants: 2, linkStyle: 'on'},
        []
      )
      expect(on.rules.rules[0].name).toBe(
        'IsLessThanNthGenerationAncestorOfAllFamilies'
      )
      expect(on.rules.rules[1].name).toBe('IsLessThanNthGenerationDescendantOf')
      expect(on.extend).toContain('parent_family_list')
      const off = request(
        'I1',
        {ancestors: 2, descendants: 2, linkStyle: 'off'},
        []
      )
      expect(off.rules.rules[0].name).toBe('IsLessThanNthGenerationAncestorOf')
      expect(off.extend).not.toContain('parent_family_list')
    }
  })
})

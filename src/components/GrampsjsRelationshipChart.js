import {html} from 'lit'

import {GrampsjsChartBase} from './GrampsjsChartBase.js'
import {RelationshipChart} from '../charts/RelationshipChart.js'
import {chartTransitionDuration, getImageUrl} from '../charts/util.js'
import {getSymbols} from '../symbols.js'
import {fetchFamilyLinkConfidence} from '../charts/linkStyle.js'

class GrampsjsRelationshipChart extends GrampsjsChartBase {
  static get properties() {
    return {
      grampsId: {type: String},
      nameDisplayFormat: {type: String},
      canEdit: {type: Boolean},
      // Collins: colour links by relation and widen them by confidence, as
      // in the tree charts
      allParents: {type: Boolean},
      _linkInfo: {state: true},
    }
  }

  constructor() {
    super()
    this.grampsId = ''
    this.allParents = false
    this._linkInfo = null
    this._linkLayout = null
    this._chart = new RelationshipChart()
  }

  render() {
    return html`<div id="container"></div>`
  }

  firstUpdated() {
    super.firstUpdated()
    this.renderRoot.getElementById('container').append(this._chart.node)
  }

  willUpdate(changed) {
    super.willUpdate(changed)
    if (!changed.has('data') && !changed.has('grampsId')) {
      return
    }
    // A selected person who is not in the data yet is still being fetched, so
    // the current chart stays until new data arrives. If the new data does not
    // contain them either, the chart is cleared.
    const root = this._graph.personByGrampsId(this.grampsId)
    if (root) {
      this._requestRelationshipLayout(this._graph, root.handle)
    } else if (changed.has('data')) {
      this._clearRelationshipLayout()
    }
  }

  updated() {
    if (!this._layout) {
      this._chart.clear()
      return
    }
    this._chart.update(this._layout, this.chartOptions())
    if (this.allParents && this._layout !== this._linkLayout) {
      this._fetchLinkInfo(this._layout)
    }
  }

  // Collins: fetches the relation and confidence of the links of `layout`
  // that are not known yet; the chart is then restyled, not laid out again
  async _fetchLinkInfo(layout) {
    this._linkLayout = layout
    const known = this._linkInfo ?? new Map()
    const missing = layout.links
      .filter(link => link.family && !known.has(`${link.family}:${link.child}`))
      .map(link => link.family)
    if (missing.length === 0) {
      if (!this._linkInfo) {
        this._linkInfo = known
      }
      return
    }
    const info = await fetchFamilyLinkConfidence(
      this.appState,
      missing,
      new Map(known)
    )
    if (layout === this._linkLayout && this.allParents) {
      this._linkInfo = info
    }
  }

  chartOptions() {
    return {
      getImageUrl: node => getImageUrl(node.person, 100),
      nameDisplayFormat: this.nameDisplayFormat,
      ...getSymbols(this.appState.settings, s => this._(s)),
      canEdit: this.canEdit,
      duration: chartTransitionDuration(),
      bboxWidth: this.containerWidth,
      bboxHeight: this.containerHeight,
      translate: s => this._(s),
      // Collins: styled links once their confidence is known (a family
      // without any gives an empty entry, so the style still shows)
      linkStyle: this.allParents ? this._linkInfo ?? new Map() : null,
    }
  }
}

window.customElements.define(
  'grampsjs-relationship-chart',
  GrampsjsRelationshipChart
)

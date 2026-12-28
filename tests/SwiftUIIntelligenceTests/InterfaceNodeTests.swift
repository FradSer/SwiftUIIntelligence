import Foundation
import Testing
@testable import SwiftUIIntelligence

@Suite struct InterfaceNodeTests {
  @Test func decodesChartGuides() throws {
    let json = """
      {
        "kind": "chart",
        "title": "Spend",
        "type": "bar",
        "labels": ["Jan", "Feb"],
        "series": [{"name": "Spend", "values": [40, 85], "texts": ["40", "85"]}],
        "range": [0, 120],
        "ticks": [{"value": 0, "text": "0"}, {"value": 120, "text": "120"}],
        "guides": [
          {"axis": "y", "value": 100, "label": "Budget", "color": "red"},
          {"axis": "y", "value": 20, "to": 60, "label": "Target", "color": "green"}
        ]
      }
      """
    let node = try JSONDecoder().decode(InterfaceNode.self, from: Data(json.utf8))
    guard case let .chart(chart) = node else {
      Issue.record("Expected chart node")
      return
    }
    #expect(chart.guides?.count == 2)
    #expect(chart.guides?.first == .init(axis: .y, value: 100, to: nil, label: "Budget", color: "red"))
    #expect(chart.guides?.last?.to == 60)
  }

  @Test func decodesTableRichMarksAndFlags() throws {
    let json = """
      {
        "kind": "table",
        "head": ["Item", "Status", "Done", "Icon"],
        "rows": [["Build", "Pass", "80%", "OK"]],
        "sides": ["start", "start", "end", "center"],
        "sortable": true,
        "searchable": true,
        "marks": [[
          null,
          {"kind": "badge", "text": "Pass", "color": "green"},
          {"kind": "progress", "value": "80%", "share": 0.8, "color": "blue"},
          {"kind": "icon", "name": "checkmark", "color": "green", "label": "OK"}
        ]]
      }
      """
    let node = try JSONDecoder().decode(InterfaceNode.self, from: Data(json.utf8))
    guard case let .table(table) = node else {
      Issue.record("Expected table node")
      return
    }
    #expect(table.sortable == true)
    #expect(table.searchable == true)
    #expect(table.marks?[0][1] == .badge(text: "Pass", color: "green", icon: nil))
    #expect(table.marks?[0][2] == .progress(value: "80%", share: 0.8, color: "blue"))
    #expect(table.marks?[0][3] == .icon(name: "checkmark", color: "green", label: "OK"))
  }

  @Test func rejectsOutOfRangeTableProgressMark() {
    let json = """
      {
        "kind": "table",
        "head": ["Done"],
        "rows": [["120%"]],
        "sides": ["end"],
        "marks": [[{"kind": "progress", "value": "120%", "share": 1.2}]]
      }
      """
    #expect(throws: (any Error).self) {
      try JSONDecoder().decode(InterfaceNode.self, from: Data(json.utf8))
    }
  }

  @Test func decodesDrawingClipAndShadow() throws {
    let json = """
      {
        "kind": "drawing",
        "label": "Clipped",
        "view": [0, 0, 100, 100],
        "shapes": [{
          "id": "s1",
          "shape": "oval",
          "points": [50, 50, 20, 20],
          "fill": "#ffcc00",
          "clip": {"shape": "rect", "points": [10, 10, 80, 80, 8]},
          "shadow": {"dx": 0, "dy": 2, "blur": 4, "color": "#00000066"}
        }]
      }
      """
    let node = try JSONDecoder().decode(InterfaceNode.self, from: Data(json.utf8))
    guard case let .drawing(drawing) = node else {
      Issue.record("Expected drawing node")
      return
    }
    #expect(drawing.shapes.first?.clip?.shape == .rect)
    #expect(drawing.shapes.first?.shadow?.blur == 4)
  }

  @Test func rejectsNegativeDrawingShadowBlur() {
    let json = """
      {
        "kind": "drawing",
        "label": "Bad",
        "view": [0, 0, 100, 100],
        "shapes": [{
          "id": "s1",
          "shape": "oval",
          "points": [50, 50, 20, 20],
          "shadow": {"dx": 0, "dy": 2, "blur": -1, "color": "#000000"}
        }]
      }
      """
    #expect(throws: (any Error).self) {
      try JSONDecoder().decode(InterfaceNode.self, from: Data(json.utf8))
    }
  }

  @Test @MainActor func contextSummaryBoundsOutput() async {
    let program = "($)=>[$.h(\"text\",0,\"Hello world from a live interactive reply.\")]"
    let session = InterfaceSession(.init(program: program), patience: 0)
    await session.settle()
    let summary = await session.contextSummary(maxCharacters: 12)
    #expect(summary == "Hello world…")
  }

  @Test func rejectsOutOfBoundsCategoricalChartXGuides() {
    for value in ["1e20", "5", "-1"] {
      let json = """
        {
          "kind": "chart",
          "title": "Sales",
          "type": "bar",
          "labels": ["Q1", "Q2"],
          "series": [{"name": "Sales", "values": [10, 20], "texts": ["10", "20"]}],
          "range": [0, 30],
          "ticks": [{"value": 0, "text": "0"}, {"value": 30, "text": "30"}],
          "guides": [{"axis": "x", "value": \(value), "label": "Bad"}]
        }
        """
      #expect(throws: (any Error).self) {
        try JSONDecoder().decode(InterfaceNode.self, from: Data(json.utf8))
      }
    }
  }

  @Test func decodesAndValidatesTableSortValues() throws {
    let good = """
      {
        "kind": "table",
        "head": ["Item", "Value"],
        "rows": [["Low", "1,5"], ["High", "10"]],
        "sides": ["start", "end"],
        "sortable": true,
        "sortValues": [[null, 1.5], [null, 10]]
      }
      """
    let node = try JSONDecoder().decode(InterfaceNode.self, from: Data(good.utf8))
    guard case let .table(table) = node else {
      Issue.record("Expected table node")
      return
    }
    #expect(table.sortValues == [[nil, 1.5], [nil, 10]])

    let bad = """
      {
        "kind": "table",
        "head": ["Item", "Value"],
        "rows": [["Low", "1,5"]],
        "sides": ["start", "end"],
        "sortValues": [[null]]
      }
      """
    #expect(throws: (any Error).self) {
      try JSONDecoder().decode(InterfaceNode.self, from: Data(bad.utf8))
    }
  }

  @Test func toneSamplesClampExtremeFiniteValues() {
    let extreme = InterfaceTone(pitch: 440, from: 1e30, length: 1e30, volume: 0.5, wave: .sine)
    #expect(InterfaceTone.samples([extreme], rate: 8_000).isEmpty)
    let hugePitch = InterfaceTone(pitch: 1e308, from: 0, length: 2, volume: 0.5, wave: .sine)
    #expect(InterfaceTone.samples([hugePitch], rate: 8_000).isEmpty)
    let negativeStart = InterfaceTone(pitch: 440, from: -10, length: 0.01, volume: 0.5, wave: .sine)
    #expect(!InterfaceTone.samples([negativeStart], rate: 8_000).isEmpty)
  }
}

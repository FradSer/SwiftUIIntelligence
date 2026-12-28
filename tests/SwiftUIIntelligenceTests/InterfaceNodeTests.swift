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
}

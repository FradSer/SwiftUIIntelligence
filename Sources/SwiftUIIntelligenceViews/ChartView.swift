import Charts
import SwiftUIIntelligence
import SwiftUI

struct ChartView: View {
    @ScaledMetric(relativeTo: .caption) private var scale: CGFloat = 1
    let chart: InterfaceNode.Chart
    let select: (Int) -> Void
    /// The place under a person's finger or pointer.
    @State private var touched: Int?
    /// The same, unless the chart lost that place in the meantime.
    private var held: Int? { touched.flatMap { chart.labels.indices.contains($0) ? $0 : nil } }

    private struct Point: Identifiable {
        let id: String
        let index: Int
        let series: Int
        /// A line stops where a value is missing, and goes on as another stretch.
        let stretch: Int
        let value: Double
    }

    private var points: [Point] {
        chart.series.indices.flatMap { series -> [Point] in
            var stretch = 0
            return chart.series[series].values.enumerated().compactMap { index, value -> Point? in
                guard let value else { stretch += 1; return nil }
                return Point(id: "\(series).\(index)", index: index, series: series, stretch: stretch, value: value)
            }
        }
    }

    /// The name of each series. Two of them can share one.
    private var names: [String] {
        chart.series.indices.map { index in
            let name = chart.series[index].name
            return name + String(repeating: "\u{200B}", count: chart.series[..<index].count { $0.name == name })
        }
    }

    /// How many times over the labels would fill an axis on a phone. A wide character counts twice.
    private var crowding: Double {
        let widest = chart.labels.map { $0.unicodeScalars.reduce(0) { $0 + ($1.isASCII ? 1 : 2) } }.max() ?? 0
        return Double(chart.labels.count * (widest + 1)) * scale / 44
    }

    /// Crowded names lie down with their bars. A sequence, such as dates, can leave out some of its labels instead.
    private var isLying: Bool {
        guard chart.type == .bar, chart.series.allSatisfy({ ($0.type ?? .bar) == .bar }) else { return false }
        return chart.isHorizontal == true
            || (crowding > 1 && chart.labels.count <= 12 && Set(chart.labels.map { $0.filter { !$0.isNumber } }).count > 1)
    }

    /// A single series of bars on its side draws as tidy rows: label, bar, value.
    /// Charts with reference guides use Swift Charts so threshold lines and bands remain visible.
    private var usesBarRows: Bool {
        chart.type == .bar && chart.isHorizontal == true && chart.series.count == 1
            && (chart.guides?.isEmpty ?? true)
            && !(chart.series.first?.values.contains(where: { ($0 ?? 0) < 0 }) ?? false)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !chart.title.isEmpty { Text(verbatim: chart.title).font(.headline) }
            if usesBarRows {
                barRows
            } else {
                Group {
                    if chart.type == .pie { pie } else if isLying { lying } else { standing }
                }
                .frame(height: height * scale)
            }
        }
        .onChange(of: touched) { if let touched, chart.canSelect == true { select(touched) } }
    }

    private var barRows: some View {
        let series = chart.series[0]
        let peak = max(series.values.compactMap(\.self).map { max(0, $0) }.max() ?? 0, .leastNonzeroMagnitude)
        let tint = series.color.map { Color(interface: $0) } ?? .accentColor
        return VStack(spacing: 13) {
            ForEach(chart.labels.indices, id: \.self) { index in
                let value = series.values.indices.contains(index) ? series.values[index] : nil
                let share = min(1, max(0, (value ?? 0) / peak))
                let text = series.texts.indices.contains(index) ? series.texts[index] : ""
                barRow(index: index, label: chart.labels[index], text: text, share: share, tint: tint)
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func barRow(index: Int, label: String, text: String, share: Double, tint: Color) -> some View {
        let isSelected = chart.selected == index || held == index
        return HStack(spacing: 12) {
            Text(verbatim: label)
                .font(.body)
                .foregroundStyle(.primary)
                .frame(minWidth: 30, alignment: .leading)
                .layoutPriority(2)
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Capsule(style: .continuous).fill(Color.primary.opacity(0.06))
                    Capsule(style: .continuous)
                        .fill(
                            LinearGradient(
                                colors: [tint.opacity(0.62), tint.opacity(0.9)],
                                startPoint: .leading, endPoint: .trailing)
                        )
                        .frame(width: share > 0 ? max(geometry.size.height, geometry.size.width * CGFloat(share)) : 0)
                        .opacity(isSelected ? 1 : 0.94)
                }
            }
            .frame(height: 22)
            Text(verbatim: text)
                .font(.body.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(.primary)
                .frame(minWidth: 66, alignment: .trailing)
                .layoutPriority(2)
        }
        .frame(minHeight: 30)
        .contentShape(.rect)
        .onTapGesture { if chart.canSelect == true { touched = index } }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: label))
        .accessibilityValue(Text(verbatim: text))
        .accessibilityAddTraits(chart.canSelect == true ? .isButton : [])
        .accessibilityAddTraits(chart.selected == index ? .isSelected : [])
    }

    /// Lying bars each take a line for their label.
    private var height: CGFloat {
        isLying ? max(180, CGFloat(chart.labels.count * (20 + 14 * (chart.isStacked == true ? 1 : chart.series.count)) + 40)) : 200
    }

    // MARK: Pie

    private var pie: some View {
        let values = chart.series.first?.values.map { max(0, $0 ?? 0) } ?? []
        let whole = values.reduce(0, +)
        return Chart(values.indices, id: \.self) { index in
            let share = whole > 0 ? values[index] / whole : 0
            SectorMark(angle: .value("", values[index]), innerRadius: .ratio(0.55), angularInset: 1)
                .foregroundStyle(by: .value("", chart.labels[index] + String(repeating: "\u{200B}", count: chart.labels[..<index].count { $0 == chart.labels[index] })))
                .opacity(chart.selected == nil || chart.selected == index ? 1 : 0.4)
                .accessibilityLabel(Text(verbatim: chart.labels[index]))
                .accessibilityValue(Text(verbatim: chart.series.first?.texts[index] ?? ""))
                .annotation(position: .overlay) {
                    // A thin slice has no room for its share.
                    if share >= 0.08 {
                        Text(share, format: .percent.precision(.fractionLength(0))).font(.caption).foregroundStyle(.white)
                    }
                }
        }
        .chartAngleSelection(value: Binding<Double?> { nil } set: { angle in
            var end = 0.0
            touched = angle.flatMap { angle in values.indices.first { end += values[$0]; return angle <= end } }
        })
    }

    // MARK: Bars, lines, areas and points

    private var standing: some View {
        Chart {
            ForEach(Array((chart.guides ?? []).enumerated()), id: \.offset) { _, guide in
                if guide.to != nil { standingGuide(guide) }
            }
            ForEach(points) { mark($0) }
            ForEach(Array((chart.guides ?? []).enumerated()), id: \.offset) { _, guide in
                if guide.to == nil { standingGuide(guide) }
            }
            if let shown = held ?? chart.selected {
                rule(shown, isTouched: held != nil)
            }
        }
        .chartYScale(domain: chart.range[0]...chart.range[1])
        .chartYAxis {
            AxisMarks(values: chart.ticks.map(\.value)) { mark in
                AxisGridLine()
                AxisValueLabel { if chart.ticks.indices.contains(mark.index) { Text(verbatim: chart.ticks[mark.index].text) } }
            }
        }
        .modifier(PlaceAxis(chart: chart, crowding: crowding, touched: $touched))
        .modifier(Colors(chart: chart, names: names))
    }

    private var lying: some View {
        Chart {
            ForEach(Array((chart.guides ?? []).enumerated()), id: \.offset) { _, guide in
                lyingGuide(guide)
            }
            ForEach(points) { point in
                bar(BarMark(x: .value("", point.value), y: .value("", String(point.index))), point)
            }
        }
        .chartXScale(domain: chart.range[0]...chart.range[1])
        .chartXAxis {
            // Texts along the bottom need more room than along the side.
            let every = chart.ticks.count > 4 ? 2 : 1
            AxisMarks(values: chart.ticks.map(\.value)) { mark in
                AxisGridLine()
                if mark.index.isMultiple(of: every), chart.ticks.indices.contains(mark.index) {
                    AxisValueLabel { Text(verbatim: chart.ticks[mark.index].text) }
                }
            }
        }
        .chartYScale(domain: chart.labels.indices.map(String.init))
        .chartYAxis {
            AxisMarks(preset: .inset, position: .leading) { mark in
                // Each label starts its band, right above its own bars.
                AxisValueLabel(centered: false, anchor: .topLeading) { Text(verbatim: chart.label(mark.as(String.self))) }
            }
        }
        .chartYSelection(value: Binding<String?> { nil } set: { touched = $0.flatMap(Int.init) })
        .modifier(Colors(chart: chart, names: names))
    }

    @ChartContentBuilder private func bar(_ mark: BarMark, _ point: Point) -> some ChartContent {
        if chart.isStacked == true { described(mark.cornerRadius(5), point) } else {
            described(mark.position(by: .value("", names[point.series])).cornerRadius(5), point)
        }
    }

    private func described(_ mark: some ChartContent, _ point: Point, opacity: Double = 1) -> some ChartContent {
        let series = chart.series[point.series]
        return mark.foregroundStyle(by: .value("", names[point.series]))
            .opacity(chart.selected == nil || chart.selected == point.index || chart.type != .bar ? opacity : 0.4)
            .accessibilityLabel(Text(verbatim: chart.series.count > 1 ? "\(chart.labels[point.index]), \(series.name)" : chart.labels[point.index]))
            .accessibilityValue(Text(verbatim: series.texts[point.index]))
    }

    @ChartContentBuilder private func mark(_ point: Point) -> some ChartContent {
        if let at = chart.at { mark(point, at: .value("", at[point.index])) } else { mark(point, at: .value("", String(point.index))) }
    }

    @ChartContentBuilder private func mark(_ point: Point, at place: PlottableValue<some Plottable>) -> some ChartContent {
        let value = PlottableValue.value("", point.value)
        let stretch = PlottableValue.value("", "\(point.series).\(point.stretch)")
        switch chart.series[point.series].type ?? chart.type {
        case .line:
            line(LineMark(x: place, y: value, series: stretch), point)
            if chart.labels.count <= 24 || chart.selected == point.index { described(PointMark(x: place, y: value).symbolSize(30), point) }
        case .area:
            // Areas that cover each other stay visible through a light fill under their line.
            if chart.isStacked == true {
                described(AreaMark(x: place, y: value, series: stretch, stacking: .standard), point)
            } else {
                described(AreaMark(x: place, y: value, series: stretch, stacking: .unstacked), point, opacity: 0.2).accessibilityHidden(true)
                line(LineMark(x: place, y: value, series: stretch), point)
            }
        case .point: described(PointMark(x: place, y: value), point)
        case .bar, .pie: bar(BarMark(x: place, y: value), point)
        }
    }

    @ChartContentBuilder private func standingGuide(_ guide: InterfaceNode.Chart.Guide) -> some ChartContent {
        let color = guide.color.map { Color(interface: $0) } ?? Color.secondary
        let overflow = AnnotationOverflowResolution(x: .fit(to: .chart), y: .fit(to: .chart))
        if guide.axis == .y {
            if let end = guide.to {
                RectangleMark(yStart: .value("", guide.value), yEnd: .value("", end))
                    .foregroundStyle(color.opacity(0.14))
                    .accessibilityHidden(true)
            } else {
                RuleMark(y: .value("", guide.value))
                    .foregroundStyle(color.opacity(0.85))
                    .lineStyle(.init(lineWidth: 1.2, dash: [5, 4]))
                    .annotation(
                        position: chart.range.count == 2 && guide.value >= chart.range[1] * 0.95 ? .bottom : .top,
                        alignment: .leading,
                        spacing: 4,
                        overflowResolution: overflow
                    ) {
                        guideLabel(guide.label, color: color)
                    }
            }
        } else if let at = chart.at, !at.isEmpty {
            if let end = guide.to {
                RectangleMark(xStart: .value("", guide.value), xEnd: .value("", end))
                    .foregroundStyle(color.opacity(0.14))
                    .accessibilityHidden(true)
            } else {
                RuleMark(x: .value("", guide.value))
                    .foregroundStyle(color.opacity(0.85))
                    .lineStyle(.init(lineWidth: 1.2, dash: [5, 4]))
                    .annotation(position: .top, spacing: 4, overflowResolution: overflow) {
                        guideLabel(guide.label, color: color)
                    }
            }
        } else {
            let startIdx = Int(guide.value.rounded())
            if chart.labels.indices.contains(startIdx) {
                if let end = guide.to, chart.labels.indices.contains(Int(end.rounded())) {
                    RectangleMark(xStart: .value("", String(startIdx)), xEnd: .value("", String(Int(end.rounded()))))
                        .foregroundStyle(color.opacity(0.14))
                        .accessibilityHidden(true)
                } else {
                    RuleMark(x: .value("", String(startIdx)))
                        .foregroundStyle(color.opacity(0.85))
                        .lineStyle(.init(lineWidth: 1.2, dash: [5, 4]))
                        .annotation(position: .top, spacing: 4, overflowResolution: overflow) {
                            guideLabel(guide.label, color: color)
                        }
                }
            }
        }
    }

    @ChartContentBuilder private func lyingGuide(_ guide: InterfaceNode.Chart.Guide) -> some ChartContent {
        let color = guide.color.map { Color(interface: $0) } ?? Color.secondary
        let overflow = AnnotationOverflowResolution(x: .fit(to: .chart), y: .fit(to: .chart))
        if guide.axis == .y {
            if let end = guide.to {
                RectangleMark(xStart: .value("", guide.value), xEnd: .value("", end))
                    .foregroundStyle(color.opacity(0.14))
                    .accessibilityHidden(true)
            } else {
                RuleMark(x: .value("", guide.value))
                    .foregroundStyle(color.opacity(0.85))
                    .lineStyle(.init(lineWidth: 1.2, dash: [5, 4]))
                    .annotation(position: .top, spacing: 4, overflowResolution: overflow) {
                        guideLabel(guide.label, color: color)
                    }
            }
        } else {
            let startIdx = Int(guide.value.rounded())
            if chart.labels.indices.contains(startIdx) {
                if let end = guide.to, chart.labels.indices.contains(Int(end.rounded())) {
                    RectangleMark(yStart: .value("", String(startIdx)), yEnd: .value("", String(Int(end.rounded()))))
                        .foregroundStyle(color.opacity(0.14))
                        .accessibilityHidden(true)
                } else {
                    RuleMark(y: .value("", String(startIdx)))
                        .foregroundStyle(color.opacity(0.85))
                        .lineStyle(.init(lineWidth: 1.2, dash: [5, 4]))
                        .annotation(position: .trailing, spacing: 4, overflowResolution: overflow) {
                            guideLabel(guide.label, color: color)
                        }
                }
            }
        }
    }

    @ViewBuilder private func guideLabel(_ text: String?, color: Color) -> some View {
        if let text, !text.isEmpty {
            GlassEffectContainer {
                Text(verbatim: text)
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(color)
                    .fixedSize()
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2.5)
                    .modifier(InterfaceGlassChip(tint: color))
            }
        }
    }

    private func line(_ mark: LineMark, _ point: Point) -> some ChartContent {
        described(mark.lineStyle(.init(lineWidth: 2, lineCap: .round, lineJoin: .round)), point)
    }

    /// The place that a person or the program picked, with its values.
    @ChartContentBuilder private func rule(_ index: Int, isTouched: Bool) -> some ChartContent {
        let place = chart.at.map { RuleMark(x: .value("", $0[index])) } ?? RuleMark(x: .value("", String(index)))
        place.foregroundStyle(Color.secondary.opacity(0.6)).lineStyle(.init(lineWidth: 1)).opacity(chart.type == .bar && !isTouched ? 0 : 1)
            .accessibilityHidden(true)
            .annotation(position: .top, spacing: 2, overflowResolution: .init(x: .fit(to: .chart), y: .fit(to: .chart))) {
                if isTouched {
                    VStack(alignment: .leading) {
                        Text(verbatim: chart.labels[index]).foregroundStyle(.secondary)
                        ForEach(chart.series.indices, id: \.self) { series in
                            let entry = chart.series[series]
                            if entry.values[index] != nil {
                                Text(verbatim: chart.series.count > 1 ? "\(entry.name) \(entry.texts[index])" : entry.texts[index]).fontWeight(.medium)
                            }
                        }
                    }
                    .font(.caption).padding(.horizontal, 8).padding(.vertical, 6)
                    .modifier(InterfaceGlassSurface(shape: .rect(cornerRadius: 10, style: .continuous)))
                }
            }
    }

    /// The axis of the places, which are names in their order or numbers on a scale.
    private struct PlaceAxis: ViewModifier {
        let chart: InterfaceNode.Chart
        let crowding: Double
        @Binding var touched: Int?

        func body(content: Content) -> some View {
            if let at = chart.at, let low = at.min(), let high = at.max(), low < high {
                // The program wrote the labels of its points, so the axis names some of them.
                let marks = Set((0...4).map { step in nearest(low + Double(step) * (high - low) / 4, at) }).sorted()
                let every = max(1, Int((crowding * Double(marks.count) / Double(at.count)).rounded(.up)))
                content.chartXScale(domain: low...high)
                    .chartXAxis {
                        AxisMarks(values: marks.map { at[$0] }) { mark in
                            AxisGridLine()
                            if mark.index.isMultiple(of: every), marks.indices.contains(mark.index) {
                                AxisValueLabel { Text(verbatim: chart.labels[marks[mark.index]]) }
                            }
                        }
                    }
                    .chartXSelection(value: Binding<Double?> { nil } set: { touched = $0.map { nearest($0, at) } })
            } else {
                let every = max(1, Int(crowding.rounded(.up)))
                content.chartXScale(domain: chart.labels.indices.map(String.init))
                    .chartXAxis {
                        AxisMarks { mark in
                            if mark.index.isMultiple(of: every) {
                                AxisValueLabel { Text(verbatim: chart.label(mark.as(String.self))) }
                            }
                        }
                    }
                    .chartXSelection(value: Binding<String?> { nil } set: { touched = $0.flatMap(Int.init) })
            }
        }

        private func nearest(_ value: Double, _ at: [Double]) -> Int {
            at.indices.min { abs(at[$0] - value) < abs(at[$1] - value) } ?? 0
        }
    }

    /// The colors that a program names, or those of the system.
    private struct Colors: ViewModifier {
        let chart: InterfaceNode.Chart
        let names: [String]
        private static let usual: [Color] = [.blue, .green, .orange, .purple, .red, .cyan, .yellow]

        func body(content: Content) -> some View {
            let shown = content.chartLegend(chart.series.count > 1 ? .automatic : .hidden)
            if chart.series.contains(where: { $0.color != nil }) {
                shown.chartForegroundStyleScale(domain: names, range: chart.series.indices.map { index in
                    chart.series[index].color.map { Color(interface: $0) } ?? Self.usual[index % Self.usual.count]
                })
            } else {
                shown.chartForegroundStyleScale(domain: names)
            }
        }
    }
}

private extension InterfaceNode.Chart {
    /// The label of a place on the axis, which can be one that the chart just lost.
    func label(_ place: String?) -> String {
        place.flatMap(Int.init).flatMap { labels.indices.contains($0) ? labels[$0] : nil } ?? ""
    }
}

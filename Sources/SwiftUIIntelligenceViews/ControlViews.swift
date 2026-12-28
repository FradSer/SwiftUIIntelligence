import SwiftUIIntelligence
import SwiftUI

/// Parts that a person uses.
struct ControlView: View {
    @Environment(\.host) private var host
    let part: InterfacePart

    var body: some View {
        switch part.node {
        case let .button(button): ButtonView(part: part, button: button)
        case let .scale(scale): ScaleView(part: part, scale: scale).disabled(scale.isDisabled == true)
        case let .toggle(toggle): toggled(toggle).disabled(toggle.isDisabled == true)
        case let .picker(picker): PickerPartView(part: part, picker: picker).disabled(picker.isDisabled == true)
        case let .input(input): InputView(part: part, input: input).disabled(input.isDisabled == true)
        case let .date(moment): MomentView(part: part, moment: moment).disabled(moment.isDisabled == true)
        case let .menu(menu): MenuView(part: part, menu: menu)
        default: EmptyView()
        }
    }

    @ViewBuilder private func toggled(_ toggle: InterfaceNode.Toggle) -> some View {
        let control = Toggle(isOn: part.flag(toggle.isOn, host)) { Text(verbatim: toggle.label) }
        if toggle.isCheckbox == true {
            #if os(macOS)
            control.toggleStyle(.checkbox)
            #else
            control.toggleStyle(CheckStyle())
            #endif
        } else {
            control.toggleStyle(.switch)
        }
    }
}

/// An entry of a checklist, which iOS has no control for. It looks like one in Reminders.
private struct CheckStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button { configuration.isOn.toggle() } label: {
            HStack(alignment: .firstTextBaseline) {
                Image(systemName: configuration.isOn ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(configuration.isOn ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                    .contentTransition(.symbolEffect(.replace))
                    .imageScale(.large)
                configuration.label.multilineTextAlignment(.leading)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityRepresentation { Toggle(isOn: configuration.$isOn) { configuration.label } }
    }
}

private struct ButtonView: View {
    @Environment(\.host) private var host
    @Environment(\.place) private var place
    let part: InterfacePart
    let button: InterfaceNode.Button

    var body: some View {
        let control = Button(role: button.isDestructive == true ? .destructive : nil) { host?.act(.click, on: part) } label: {
            // The style surrounds its label with room of its own. The keys of a pad are equally wide.
            IconLabel(text: button.label.isEmpty && button.icon == nil ? " " : button.label, icon: button.icon)
                .frame(maxWidth: place == .grid ? .infinity : nil)
                .frame(width: button.width.map { max(0, $0 - 24) }, height: button.height.map { max(0, $0 - 14) })
        }
        .disabled(button.isDisabled == true)
        .accessibilityLabel(Text(verbatim: button.about ?? ""), isEnabled: button.about != nil)
        // Each style keeps its own target inside a list row.
        Group {
            switch button.look {
            case .prominent: control.buttonStyle(.glassProminent)
            case .plain: control.buttonStyle(.borderless)
            case nil: control.buttonStyle(.glass)
            }
        }
        // The square of a board stays one.
        .buttonBorderShape((button.height ?? 0) > 44 ? .roundedRectangle : .automatic)
    }
}

private struct MenuView: View {
    @Environment(\.host) private var host
    let part: InterfacePart
    let menu: InterfaceNode.Menu

    var body: some View {
        Menu {
            ForEach(menu.items.indices, id: \.self) { index in
                let item = menu.items[index]
                Button(role: item.isDestructive == true ? .destructive : nil) { host?.act(.choice(index), on: part) } label: {
                    IconLabel(text: item.label, icon: item.icon)
                }
                .disabled(item.isDisabled == true)
            }
        } label: { IconLabel(text: menu.label, icon: menu.icon) }
        .menuStyle(.button).buttonStyle(.glass)
        .fixedSize()
    }
}

private struct ScaleView: View {
    @Environment(\.host) private var host
    let part: InterfacePart
    let scale: InterfaceNode.Scale

    var body: some View {
        let entered: Double? = if case let .number(value) = part.entered { value } else { nil }
        let value = Binding { min(scale.high, max(scale.low, entered ?? scale.value)) } set: { host?.act(.number($0), on: part) }
        let reading = HStack(alignment: .firstTextBaseline) {
            Text(verbatim: scale.label)
            Spacer(minLength: 8)
            // A long label wraps before its value does.
            Text(verbatim: scale.text).monospacedDigit().contentTransition(.numericText()).following(scale.text, part)
                .foregroundStyle(.secondary).layoutPriority(1)
        }
        if scale.kind == .stepper {
            Stepper(value: value, in: scale.low...scale.high, step: scale.step) { reading }
        } else {
            VStack(alignment: .leading) {
                reading.accessibilityHidden(true)
                slider(value).labelsHidden().accessibilityValue(Text(verbatim: scale.text), isEnabled: !scale.text.isEmpty)
            }
        }
    }

    /// The system marks every step of a slider, which only reads well for a few.
    @ViewBuilder private func slider(_ value: Binding<Double>) -> some View {
        let label = Text(verbatim: scale.label)
        if (scale.high - scale.low) / scale.step <= 20 {
            Slider(value: value, in: scale.low...scale.high, step: scale.step) { label }
        } else {
            Slider(value: value, in: scale.low...scale.high) { label }
        }
    }
}

private struct PickerPartView: View {
    @Environment(\.host) private var host
    let part: InterfacePart
    let picker: InterfaceNode.Picker

    var body: some View {
        let entered: Int? = if case let .choice(index) = part.entered { index } else { nil }
        if picker.isMultiple == true {
            let selected = Set(picker.selected).symmetricDifference(entered.map { [$0] } ?? [])
            VStack(alignment: .leading) {
                if !picker.label.isEmpty { Text(verbatim: picker.label) }
                Flow(spacing: 8) {
                    ForEach(picker.options.indices, id: \.self) { index in
                        Toggle(isOn: Binding { selected.contains(index) } set: { _ in host?.act(.choice(index), on: part) }) {
                            IconLabel(text: picker.options[index].label, icon: picker.options[index].icon)
                        }
                        .toggleStyle(.button).buttonStyle(.glass)
                    }
                }
            }
        } else {
            ChoiceView(label: picker.label, options: picker.options, selected: entered ?? picker.selected.first, look: picker.look) {
                host?.act(.choice($0), on: part)
            }
        }
    }
}

/// One of several options, as segments while their words fit and as a menu otherwise.
struct ChoiceView: View {
    let label: String
    let options: [InterfaceNode.Option]
    let selected: Int?
    let look: InterfaceNode.Picker.Look?
    let select: (Int) -> Void

    var body: some View {
        switch look {
        case .menu: menu
        case .list: list
        default:
            ViewThatFits(in: .horizontal) {
                if options.count <= (look == .segments ? 6 : 4) { segments }
                menu
            }
        }
    }

    private var segments: some View {
        VStack(alignment: .leading) {
            if !label.isEmpty { Text(verbatim: label).accessibilityHidden(true) }
            picker.pickerStyle(.segmented).labelsHidden().fixedSize()
        }
    }

    @ViewBuilder private var menu: some View {
        let control = picker.pickerStyle(.menu).labelsHidden()
        if label.isEmpty { control } else { LabeledContent { control } label: { Text(verbatim: label) } }
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !label.isEmpty { Text(verbatim: label).foregroundStyle(.secondary) }
            ForEach(options.indices, id: \.self) { index in
                Button { select(index) } label: {
                    HStack {
                        IconLabel(text: options[index].label, icon: options[index].icon).multilineTextAlignment(.leading)
                        Spacer(minLength: 8)
                        Image(systemName: "checkmark").foregroundStyle(.tint).opacity(index == selected ? 1 : 0)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(index == selected ? .isSelected : [])
                if index < options.count - 1 { Divider() }
            }
        }
    }

    private var picker: some View {
        Picker(selection: Binding { selected } set: { if let index = $0 { select(index) } }) {
            if selected == nil { Text(verbatim: "—").tag(Int?.none) }
            ForEach(options.indices, id: \.self) {
                IconLabel(text: options[$0].label, icon: options[$0].icon).tag(Int?.some($0))
            }
        } label: { Text(verbatim: label) }
    }
}

private struct InputView: View {
    @Environment(\.host) private var host
    let part: InterfacePart
    let input: InterfaceNode.Input

    var body: some View {
        let entered: String? = if case let .text(text) = part.entered { text } else { nil }
        let text = Binding { entered ?? input.text } set: { if $0 != entered ?? input.text { host?.act(.text($0), on: part) } }
        VStack(alignment: .leading, spacing: 6) {
            if !input.label.isEmpty { Text(verbatim: input.label).accessibilityHidden(true) }
            // Without a prompt of its own, the field would repeat the label above it.
            TextField(text: text, prompt: Text(verbatim: input.placeholder),
                      axis: input.isLong == true ? .vertical : .horizontal) { Text(verbatim: input.label) }
                .textFieldStyle(.plain)
                .lineLimit(input.isLong == true ? 3...8 : 1...1)
                .padding(.horizontal, 14)
                .padding(.vertical, input.isLong == true ? 10 : 9)
                .modifier(InterfaceGlassSurface(shape: .rect(cornerRadius: 14, style: .continuous)))
                #if os(iOS)
                .keyboardType(input.isNumber == true ? .numbersAndPunctuation : .default)
                #endif
                .submitLabel(input.canSubmit == true ? .done : .return)
                .onSubmit { if input.canSubmit == true { host?.act(.submit, on: part) } }
        }
    }
}

private struct MomentView: View {
    @Environment(\.host) private var host
    let part: InterfacePart
    let moment: InterfaceNode.Moment

    var body: some View {
        let entered: String? = if case let .text(text) = part.entered { text } else { nil }
        if let date = date(entered ?? moment.value) {
            DatePicker(selection: Binding { date } set: { host?.act(.text(text($0)), on: part) }, in: range,
                       displayedComponents: moment.has == .date ? .date : moment.has == .time ? .hourAndMinute : [.date, .hourAndMinute]) {
                Text(verbatim: moment.label)
            }
        } else {
            // The control always shows a date, so it starts once there is one.
            LabeledContent {
                Button { host?.act(.text(text(min(range.upperBound, max(range.lowerBound, .now)))), on: part) } label: {
                    Image(systemName: moment.has == .time ? "clock" : "calendar")
                }
                .buttonStyle(.glass)
            } label: { Text(verbatim: moment.label) }
        }
    }

    private var range: ClosedRange<Date> {
        let low = moment.low.flatMap(date) ?? .distantPast, high = moment.high.flatMap(date) ?? .distantFuture
        return low <= high ? low...high : .distantPast ... .distantFuture
    }

    /// Dates of a program are those of the usual calendar, whatever calendar the person reads.
    private static let calendar = Calendar(identifier: .gregorian)

    private func date(_ text: String) -> Date? {
        let numbers = text.split(whereSeparator: { "-T:".contains($0) }).compactMap { Int($0) }
        var parts = DateComponents()
        switch (moment.has, numbers.count) {
        case (.date, 3), (.both, 5):
            (parts.year, parts.month, parts.day) = (numbers[0], numbers[1], numbers[2])
            if numbers.count == 5 { (parts.hour, parts.minute) = (numbers[3], numbers[4]) }
        case (.time, 2):
            parts = Self.calendar.dateComponents([.year, .month, .day], from: .now)
            (parts.hour, parts.minute) = (numbers[0], numbers[1])
        default: return nil
        }
        return Self.calendar.date(from: parts)
    }

    private func text(_ date: Date) -> String {
        let parts = Self.calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        let day = String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
        let time = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
        return moment.has == .date ? day : moment.has == .time ? time : "\(day)T\(time)"
    }
}

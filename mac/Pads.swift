import AppKit
import IOKit.hid

/// Reads gamepads directly over HID. WebKit and GameController miss simple pads such as the 8BitDo Micro.
/// Inputs are named like in game.js: B0 = first button, A1- = axis 1 towards minus, HU/HR/HD/HL = D-pad.
@MainActor
final class Pads {
    private let manager = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))
    private var held: [IOHIDElement: Set<String>] = [:]
    private var names: [IOHIDDevice: String] = [:]
    /// A newly pressed input, and how many milliseconds ago it was pressed.
    var onPress: (String, Double) -> Void = { _, _ in }
    var onRelease: (String, Double) -> Void = { _, _ in }
    var onChange: ([String]) -> Void = { _ in }
    var connected: [String] { names.values.sorted() }

    func start() {
        let kinds = [kHIDUsage_GD_GamePad, kHIDUsage_GD_Joystick].map { [kIOHIDDeviceUsagePageKey: kHIDPage_GenericDesktop, kIOHIDDeviceUsageKey: $0] }
        IOHIDManagerSetDeviceMatchingMultiple(manager, kinds as CFArray)
        let me = Unmanaged.passUnretained(self).toOpaque()
        // The callbacks arrive on the main run loop, where the manager is scheduled.
        IOHIDManagerRegisterDeviceMatchingCallback(manager, { context, _, _, device in
            MainActor.assumeIsolated { Unmanaged<Pads>.fromOpaque(context!).takeUnretainedValue().added(device) }
        }, me)
        IOHIDManagerRegisterDeviceRemovalCallback(manager, { context, _, _, device in
            MainActor.assumeIsolated { Unmanaged<Pads>.fromOpaque(context!).takeUnretainedValue().removed(device) }
        }, me)
        IOHIDManagerRegisterInputValueCallback(manager, { context, _, _, value in
            MainActor.assumeIsolated { Unmanaged<Pads>.fromOpaque(context!).takeUnretainedValue().changed(value) }
        }, me)
        IOHIDManagerScheduleWithRunLoop(manager, CFRunLoopGetMain(), CFRunLoopMode.commonModes.rawValue)
        IOHIDManagerOpen(manager, IOOptionBits(kIOHIDOptionsTypeNone))
    }

    private func added(_ device: IOHIDDevice) {
        names[device] = IOHIDDeviceGetProperty(device, kIOHIDProductKey as CFString) as? String ?? "Gamepad"
        onChange(connected)
    }
    private func removed(_ device: IOHIDDevice) {
        names[device] = nil
        held = held.filter { IOHIDElementGetDevice($0.key) != device }
        onChange(connected)
    }

    private func changed(_ value: IOHIDValue) {
        let element = IOHIDValueGetElement(value)
        guard let now = Self.inputs(page: Int(IOHIDElementGetUsagePage(element)), usage: Int(IOHIDElementGetUsage(element)),
                                    value: IOHIDValueGetIntegerValue(value), min: IOHIDElementGetLogicalMin(element), max: IOHIDElementGetLogicalMax(element)) else { return }
        let before = held[element] ?? []
        held[element] = now
        var base = mach_timebase_info_data_t()
        mach_timebase_info(&base)
        let ticks = mach_absolute_time(), then = IOHIDValueGetTimeStamp(value)
        let age = ticks > then ? Double(ticks - then) * Double(base.numer) / Double(base.denom) / 1e6 : 0
        for name in before.subtracting(now).sorted() { onRelease(name, age) }
        for name in now.subtracting(before).sorted() { onPress(name, age) }
    }

    /// The names that are active for one element's value, or nil if the element is not used.
    nonisolated static func inputs(page: Int, usage: Int, value: Int, min: Int, max: Int) -> Set<String>? {
        if page == kHIDPage_Button { return value != 0 ? ["B\(usage - 1)"] : [] }
        guard page == kHIDPage_GenericDesktop else { return nil }
        if usage == kHIDUsage_GD_Hatswitch { // eight directions clockwise from up, anything else is centred
            guard value >= min, value <= max, max - min == 7 else { return [] }
            return [["HU"], ["HU", "HR"], ["HR"], ["HR", "HD"], ["HD"], ["HD", "HL"], ["HL"], ["HL", "HU"]][value - min]
        }
        guard usage == kHIDUsage_GD_X || usage == kHIDUsage_GD_Y, max > min else { return nil }
        let axis = usage - kHIDUsage_GD_X, place = Double(value - min) / Double(max - min)
        return place < 0.25 ? ["A\(axis)-"] : place > 0.75 ? ["A\(axis)+"] : []
    }
}

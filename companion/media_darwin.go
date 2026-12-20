//go:build darwin && cgo

package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework AppKit
#import <AppKit/AppKit.h>
#include <IOKit/hidsystem/ev_keymap.h>

// Media keys are NX system-defined events, which only AppKit can build.
static void postMediaKey(int key) {
	@autoreleasepool {
		for (int down = 1; down >= 0; down--) {
			NSEvent *event = [NSEvent otherEventWithType:NSEventTypeSystemDefined
			                                    location:NSZeroPoint
			                               modifierFlags:(down ? 0xa00 : 0xb00)
			                                   timestamp:0
			                                windowNumber:0
			                                     context:nil
			                                     subtype:8
			                                       data1:((key << 16) | ((down ? 0xa : 0xb) << 8))
			                                       data2:-1];
			CGEventRef cgEvent = [event CGEvent];
			if (cgEvent) {
				CGEventPost(kCGHIDEventTap, cgEvent);
			}
		}
	}
}
*/
import "C"

var quartzMediaKeys = map[mediaKey]C.int{
	volumeUpKey:   C.NX_KEYTYPE_SOUND_UP,
	volumeDownKey: C.NX_KEYTYPE_SOUND_DOWN,
	muteKey:       C.NX_KEYTYPE_MUTE,
}

func (d *quartzDriver) TapMediaKey(key mediaKey) {
	C.postMediaKey(quartzMediaKeys[key])
}

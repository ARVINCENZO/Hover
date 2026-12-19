// A tiny macOS window with three buttons, for checking real desktop control
// against something that is safe to click. Each click is printed as one JSON
// line and removes the button, so a controller can verify its own effect.
//
//   clang -fobjc-arc -framework Cocoa scripts/fixture-window.m -o /tmp/hover-fixture
//   /tmp/hover-fixture
#import <Cocoa/Cocoa.h>

@interface Board : NSObject <NSApplicationDelegate>
@property(strong) NSWindow *window;
@end

@implementation Board
- (void)press:(NSButton *)sender {
    printf("{\"clicked\":\"%s\"}\n", sender.title.UTF8String);
    fflush(stdout);
    [sender removeFromSuperview];
}
- (void)applicationDidFinishLaunching:(NSNotification *)note {
    self.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 560, 220)
                                              styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable
                                                backing:NSBackingStoreBuffered
                                                  defer:NO];
    self.window.title = @"Hover Fixture";
    NSArray<NSString *> *titles = @[ @"Refresh", @"Export", @"Archive" ];
    for (NSUInteger i = 0; i < titles.count; i++) {
        NSButton *button = [NSButton buttonWithTitle:titles[i] target:self action:@selector(press:)];
        button.frame = NSMakeRect(40 + i * 170, 90, 140, 36);
        [self.window.contentView addSubview:button];
    }
    [self.window center];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    printf("{\"ready\":true}\n");
    fflush(stdout);
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app {
    return YES;
}
@end

int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        app.activationPolicy = NSApplicationActivationPolicyRegular;
        Board *board = [Board new];
        app.delegate = board;
        [app run];
    }
    return 0;
}

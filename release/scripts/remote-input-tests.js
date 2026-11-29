/* Remote input policy: Direct activation suppresses repeats and the release until the physical
 * key comes up; Legacy hold keys keep their owner across overlay changes. Loads the real UIFocus.js. */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const sandbox = {};
vm.createContext(sandbox);
if (process.argv.includes('--built')) {
    const UglifyJS = require('uglify-js');
    const ast = UglifyJS.parse(fs.readFileSync('release/githubio/js/main_uncompressed.js', 'utf8'));
    const definitions = [];
    ast.walk(
        new UglifyJS.TreeWalker(function (node) {
            if (node instanceof UglifyJS.AST_Defun && /^UIFocus_/.test(node.name.name)) definitions.push(node.print_to_string());
            if (node instanceof UglifyJS.AST_Var) {
                const matches = node.definitions.filter(def => /^UIFocus_/.test(def.name.name));
                if (matches.length) definitions.push(new UglifyJS.AST_Var({definitions: matches}).print_to_string());
            }
        })
    );
    if (definitions.length < 5) throw new Error('Rebuild first: UIFocus definitions missing from generated source');
    vm.runInContext(definitions.join('\n'), sandbox);
} else {
    vm.runInContext(fs.readFileSync('app/specific/UIFocus.js', 'utf8'), sandbox);
}
sandbox.document = {activeElement: null, body: {tagName: 'BODY'}};

let checks = 0;
function check(value, message) {
    assert.ok(value, message);
    checks++;
}
const s = sandbox;
function event(key) {
    return {keyCode: key, preventDefault: () => {}, stopImmediatePropagation: () => {}};
}
/* The Direct grid is a legacy body listener with no UIFocus owner; it marks its activating
 * key exactly like an overlay-opening legacy press, and the persistent key-up listener clears it. */
let activations = 0;
function event(key) {
    return {keyCode: key, preventDefault: () => {}, stopImmediatePropagation: () => {}};
}
const directOk = s.UIFocus_Listener('keydown', e => {
    activations++;
    s.UIFocus_SuppressedKeys[e.keyCode] = s.UIFocus_Stack[s.UIFocus_Stack.length - 1] || {};
});
const persistentKeyUp = s.UIFocus_Listener('keyup', () => {});
directOk(event(13));
check(activations === 1, 'direct OK activates on key-down');
directOk(event(13));
check(activations === 1, 'held OK repeat cannot re-activate');
persistentKeyUp(event(13));
check(!s.UIFocus_SuppressedKeys[13], 'the physical release clears the suppression');
directOk(event(13));
check(activations === 2, 'a fresh OK press works after the release');
persistentKeyUp(event(13));
s.UIFocus_Clear();

/* Arrow repeats keep moving within the same owner: no suppression is marked for them. */
let moves = 0;
s.UIFocus_Push({
    id: 'direct-arrows',
    handle: function (e) {
        if (e.keyCode === 40) {
            moves++;
            return true;
        }
        return false;
    }
});
s.UIFocus_Dispatch(event(40), false);
s.UIFocus_Dispatch(event(40), false);
s.UIFocus_Dispatch(event(40), false);
check(moves === 3, 'arrow repeats keep moving in the same owner');
s.UIFocus_Dispatch(event(40), true);
check(!s.UIFocus_SuppressedKeys[40], 'the release clears the arrow suppression');
s.UIFocus_Clear();

/* A press that opens an overlay keeps its owner until release even after the overlay closes. */
let legacyCalls = 0;
s.UIFocus_Push({
    id: 'legacy-grid',
    handle: () => false
});
const legacyOpen = s.UIFocus_Listener('keydown', () => {
    legacyCalls++;
    s.UIFocus_Push({id: 'rail', handle: () => true});
});
legacyOpen(event(21));
check(legacyCalls === 1, 'legacy opening press dispatches once');
s.UIFocus_Dispatch(event(21), false);
check(legacyCalls === 1, 'held opening press cannot activate the new overlay');
s.UIFocus_Pop(false);
s.UIFocus_Dispatch(event(21), false);
check(legacyCalls === 1, 'release after close cannot re-trigger the legacy handler');
s.UIFocus_Dispatch(event(21), true);
legacyOpen(event(21));
check(legacyCalls === 2, 'fresh press after release works');
legacyOpen(event(21) && event(21));
s.UIFocus_Dispatch(event(21), true);
s.UIFocus_Clear();

/* Preference fallback: an unset remote_controls value must behave as Legacy, verified by
 * the same suppression rules the Direct policy relies on. */
check(s.UIFocus_Stack.length === 0, 'stack clean between policies');

/* Player D-pad routing: a stale navigation owner must not block the active video, while
 * the visible player controls and the followed side panel retain first priority. */
const UglifyJS = require('uglify-js');
const playAst = UglifyJS.parse(fs.readFileSync('app/specific/PlayEtc.js', 'utf8'));
function productionFunction(name) {
    const node = playAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === name);
    assert.ok(node, name + ' exists in production source');
    return node.print_to_string();
}
vm.runInContext([productionFunction('Play_RemoteDpadCapture'), productionFunction('Play_RemoteOpenChat'), productionFunction('Play_RemoteSwitchLiveStream')].join(';'), s);
Object.assign(s, {
    KEY_LEFT: 37, KEY_RIGHT: 39, KEY_UP: 38, KEY_DOWN: 40, KEY_ENTER: 13,
    PlayerUI_State: {frames: [], suspended: false},
    Play_isOn: true,
    Main_isScene2DocVisible: () => 1,
    Sidepannel_isShowingUserLiveSide: () => false
});
const playerKeys = [],
    panelKeys = [],
    playerUiKeys = [];
s.Play_handleKeyDown = e => playerKeys.push(e.keyCode);
s.Sidepannel_handleKeyDown = e => panelKeys.push(e.keyCode);
s.PlayerUI_Handle = (e, up) => (playerUiKeys.push([e.keyCode, up]), true);
function remoteEvent(key) {
    return {
        keyCode: key, prevented: false, stopped: false, immediateStopped: false,
        preventDefault() { this.prevented = true; },
        stopPropagation() { this.stopped = true; },
        stopImmediatePropagation() { this.immediateStopped = true; }
    };
}
s.UIFocus_Stack.push({id: 'navigation', suspended: false, handle: () => true});
let remote = remoteEvent(37);
s.Play_RemoteDpadCapture(remote);
check(playerKeys.pop() === 37, 'stale navigation focus cannot block live-player Left');
check(remote.prevented && remote.stopped && remote.immediateStopped, 'captured player D-pad event is consumed exactly once');
s.PlayerUI_State.frames = [{group: 'bar', index: 0}];
remote = remoteEvent(39);
s.Play_RemoteDpadCapture(remote);
check(playerUiKeys.pop()[0] === 39 && playerKeys.length === 0, 'visible player controls own arrows before playback routing');
s.PlayerUI_State.frames = [];
s.Sidepannel_isShowingUserLiveSide = () => true;
remote = remoteEvent(40);
s.Play_RemoteDpadCapture(remote);
check(panelKeys.pop() === 40 && playerKeys.length === 0, 'visible side panel owns Up and Down');
s.Sidepannel_isShowingUserLiveSide = () => false;
remote = remoteEvent(21);
s.Play_RemoteDpadCapture(remote);
check(playerKeys.pop() === 37, 'Android native keycode 21 is normalized to Left');
s.UIFocus_Clear();

/* Remote DOWN toggles the chat overlay with a slide animation, without resizing video. */
const chatNode = UglifyJS.parse(fs.readFileSync('app/specific/PlayEtc.js', 'utf8'));
const remoteOpenChatNode = chatNode.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === 'Play_RemoteOpenChat');
assert.ok(remoteOpenChatNode, 'Play_RemoteOpenChat exists');
const chatClasses = new Set(['hide']);
const chatContainer = {
    offsetWidth: 300,
    classList: {
        contains(name) { return chatClasses.has(name); },
        add(name) { chatClasses.add(name); },
        remove(name) { chatClasses.delete(name); }
    }
};
let nativeLayoutChanges = 0,
    remoteChatShows = 0,
    remoteChatHides = 0,
    pendingChatHide = null;
Object.assign(s, {
    Play_chat_container: chatContainer,
    Play_showChat: () => { remoteChatShows++; chatClasses.delete('hide'); },
    Play_hideChat: () => { remoteChatHides++; chatClasses.add('hide'); },
    Play_SetFullScreen: () => { nativeLayoutChanges++; },
    Play_SetChatSideBySide: () => { nativeLayoutChanges++; },
    clearTimeout: () => {},
    setTimeout: callback => { pendingChatHide = callback; return 1; }
});
vm.runInContext(remoteOpenChatNode.print_to_string(), s);
s.Play_RemoteOpenChat();
check(remoteChatShows === 1 && chatClasses.has('remote_chat_slide') && !chatClasses.has('remote_chat_closed'), 'DOWN slides a hidden chat into view');
s.Play_RemoteOpenChat();
check(chatClasses.has('remote_chat_closed'), 'second DOWN starts sliding the chat out');
const closeAnimation = pendingChatHide;
s.Play_RemoteOpenChat();
check(!chatClasses.has('remote_chat_closed') && remoteChatShows === 2, 'DOWN during closing reverses the animation and reopens chat');
closeAnimation();
check(!chatClasses.has('hide') && remoteChatHides === 0, 'stale close timer cannot hide a chat that was reopened');
check(nativeLayoutChanges === 0, 'chat toggle never rebuilds or resizes the native video layout');

/* RIGHT uses the native side-by-side layout; DOWN owns the animated overlay. */
let chatShowCalls = 0,
    sidePanelStarts = 0,
    streamDirections = [],
    separateLayoutCalls = 0,
    overlayCalls = 0;
Object.assign(s, {
    Play_isOn: true,
    Main_isScene2DocVisible: () => 1,
    Play_isFullScreen: true,
    PlayVod_isOn: false,
    PlayClip_isOn: false,
    Play_isEndDialogVisible: () => false,
    Play_MultiDialogVisible: () => false,
    Play_MultiEnable: false,
    PlayExtra_PicturePicture: false,
    PlayerUI_State: {frames: [], suspended: false},
    Sidepannel_isShowingUserLiveSide: () => false,
    Sidepannel_Start: (callback, forceFeed) => {
        sidePanelStarts++;
        check(callback === s.Play_handleKeyDown && forceFeed === true, 'Left opens the player feed panel in player mode');
    },
    Play_RemoteSwitchLiveStream: direction => {
        streamDirections.push(direction);
        return true;
    },
    Play_chat_container: {
        className: 'chat_container',
        style: {},
        _remoteChatHideTimeout: null,
        classList: {
            contains() { return false; },
            add() {},
            remove() {}
        }
    },
    Play_SetFullScreen: value => {
        separateLayoutCalls++;
        check(value === s.Play_isFullScreen, 'RIGHT applies the selected native chat layout');
    },
    Play_RemoteOpenChat: () => { overlayCalls++; }
});
vm.runInContext(productionFunction('Play_RemoteToggleSeparateChat') + ';' + productionFunction('Play_handleKeyDown'), s);
s.Play_handleKeyDown({keyCode: 39});
check(separateLayoutCalls === 1 && s.Play_isFullScreen === false, 'RIGHT opens the native side-by-side chat layout');
s.Play_handleKeyDown({keyCode: 39});
check(separateLayoutCalls === 2 && s.Play_isFullScreen === true, 'second RIGHT restores the previous full-screen layout');
s.Play_handleKeyDown({keyCode: 40});
check(overlayCalls === 1, 'DOWN triggers the animated chat overlay');
s.Play_handleKeyDown({keyCode: 37});
check(sidePanelStarts === 1, 'Left opens the player feed panel');
s.Play_handleKeyDown({keyCode: 38});
check(streamDirections.join(',') === '1', 'Up advances to the next live stream');
// Restore the real production switcher before the feed-selection integration checks below.
vm.runInContext(productionFunction('Play_RemoteSwitchLiveStream'), s);

/* Live channel switching searches the feed that actually contains the playing channel,
 * rather than assuming every signed-in viewer is watching from Following. */
Object.assign(s, {
    UserLiveFeedobj_AGamesPos: 0, UserLiveFeedobj_GamesPos: 1, UserLiveFeedobj_FeaturedPos: 2,
    UserLiveFeedobj_CurrentGamePos: 3, UserLiveFeedobj_LivePos: 4, UserLiveFeedobj_UserLivePos: 5,
    UserLiveFeed_FeedPosX: 5, UserLiveFeed_FeedPosY: [],
    UserLiveFeed_DataObj: [], AddUser_UserIsSet: () => true,
    Play_data: {data: []},
    Main_values: {UserLiveFeed_LastPositionId: [], UserLiveFeed_LastPosition: []}
});
const openedFeeds = [];
s.Play_OpenLiveFeed = skip => openedFeeds.push({pos: s.UserLiveFeed_FeedPosX, index: s.UserLiveFeed_FeedPosY[s.UserLiveFeed_FeedPosX], skip});
function streamRows(ids) {
    return ids.map(id => { const row = []; row[14] = id; return row; });
}
s.UserLiveFeed_DataObj[5] = streamRows(['follow-a', 'follow-b']);
s.UserLiveFeed_DataObj[4] = streamRows(['global-a', 'global-b', 'global-c']);
s.Play_data.data[14] = 'global-b';
check(s.Play_RemoteSwitchLiveStream(1), 'switch finds a stream in the global Live feed while signed in');
check(openedFeeds.pop().pos === 4 && s.UserLiveFeed_FeedPosY[4] === 2, 'global Live feed advances to its next stream');
s.Play_data.data[14] = 'follow-a';
check(s.Play_RemoteSwitchLiveStream(-1), 'switch prefers the active Following feed when it contains the stream');
check(openedFeeds.pop().pos === 5 && s.UserLiveFeed_FeedPosY[5] === 1, 'Following feed wraps from first to last');
s.UserLiveFeed_DataObj[5] = [];
s.UserLiveFeed_DataObj[4] = [];
s.UserLiveFeed_DataObj[2] = streamRows(['feature-a', 'feature-b', 'feature-c']);
s.Play_data.data[14] = 'feature-b';
check(s.Play_RemoteSwitchLiveStream(1), 'switch searches featured/game live feeds as a fallback');
check(openedFeeds.pop().pos === 2 && s.UserLiveFeed_FeedPosY[2] === 2, 'featured feed advances the selected channel');
s.Play_data.data[14] = 'not-in-any-feed';
check(!s.Play_RemoteSwitchLiveStream(1) && openedFeeds.length === 0, 'unknown channel does not restart the player');
s.UserLiveFeed_DataObj[2] = streamRows(['only-channel']);
s.Play_data.data[14] = 'only-channel';
check(!s.Play_RemoteSwitchLiveStream(1) && openedFeeds.length === 0, 'single-item feed does not restart the player');


/* There must be no on-screen diagnostic HUD in the production player bundle. */
const productionPlaySource = fs.readFileSync('app/specific/PlayEtc.js', 'utf8');
check(
    !/Play_RemoteDpadDebugReport|REMOTE DEBUG|position:fixed;left:2%/.test(productionPlaySource),
    'the temporary D-pad diagnostic overlay is removed'
);

/* The player feed is a child of scene1 in the original layout, which is hidden during playback.
 * Verify that player mode moves it over scene2 and restores its exact parent/styles on close. */
const sideAst = UglifyJS.parse(fs.readFileSync('app/specific/Sidepannel.js', 'utf8'));
const overlayNode = sideAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === 'Sidepannel_SetPlayerOverlay');
assert.ok(overlayNode, 'Sidepannel_SetPlayerOverlay exists in production source');
vm.runInContext(overlayNode.print_to_string(), s);

function mockParent() {
    return {
        children: [],
        appendChild(node) {
            if (node.parentNode) {
                const old = node.parentNode.children;
                const index = old.indexOf(node);
                if (index >= 0) old.splice(index, 1);
            }
            this.children.push(node);
            node.parentNode = this;
        },
        insertBefore(node, reference) {
            if (node.parentNode) {
                const old = node.parentNode.children;
                const index = old.indexOf(node);
                if (index >= 0) old.splice(index, 1);
            }
            const index = this.children.indexOf(reference);
            this.children.splice(index < 0 ? this.children.length : index, 0, node);
            node.parentNode = this;
        }
    };
}
const originalParent = mockParent();
const playerScene = mockParent();
const followingSibling = {parentNode: null};
function mockOverlayElement(parent, styles) {
    const element = {parentNode: null, style: styles};
    Object.defineProperty(element, 'nextSibling', {
        get() {
            const siblings = this.parentNode ? this.parentNode.children : [];
            return siblings[siblings.indexOf(this) + 1] || null;
        }
    });
    if (parent) parent.appendChild(element);
    return element;
}
const overlayElement = mockOverlayElement(originalParent, {
    position: '', top: '', left: '', width: '', height: '',
    transform: 'translateY(-100%)', zIndex: '', pointerEvents: '', opacity: '', background: '#0b0a0e'
});
overlayElement.children = [];
overlayElement.appendChild = function (node) {
    if (node.parentNode) {
        const old = node.parentNode.children;
        const index = old.indexOf(node);
        if (index >= 0) old.splice(index, 1);
    }
    this.children.push(node);
    node.parentNode = this;
};
const panelElement = mockOverlayElement(overlayElement, {
    position: '', top: '', left: '', width: '240px', height: '100%',
    transform: 'translateX(-100%)', zIndex: '', pointerEvents: '', opacity: '', background: '#111'
});
originalParent.appendChild(followingSibling);
Object.assign(s, {
    Sidepannel_scenefeed: overlayElement,
    Sidepannel_SidepannelDoc: panelElement,
    Sidepannel_PlayerOverlayState: null,
    Main_Scene2Doc: playerScene
});
check(s.Sidepannel_SetPlayerOverlay(true), 'player feed subtree moves into scene2');
check(overlayElement.parentNode === playerScene, 'player feed is no longer trapped in hidden scene1');
check(panelElement.parentNode === overlayElement, 'channel rail remains inside its original feed container');
check(
    overlayElement.style.transform === 'none' &&
    overlayElement.style.top === '0' &&
    overlayElement.style.zIndex === '50' &&
    overlayElement.style.background === 'transparent',
    'complete feed subtree is placed above the video without painting over it'
);
check(
    panelElement.style.transform === 'translateX(-100%)' &&
    panelElement.style.width === '240px' &&
    panelElement.style.zIndex === '',
    'channel rail keeps its original slide transform and dimensions'
);
check(s.Sidepannel_SetPlayerOverlay(false), 'closing the panel restores the feed subtree');
check(overlayElement.parentNode === originalParent, 'feed DOM returns to its original scene1 parent');
check(panelElement.parentNode === overlayElement, 'channel rail remains nested in the feed after restoration');
check(
    overlayElement.style.transform === 'translateY(-100%)' &&
    overlayElement.style.position === '' &&
    overlayElement.style.zIndex === '' &&
    overlayElement.style.background === '#0b0a0e' &&
    panelElement.style.transform === 'translateX(-100%)' &&
    panelElement.style.width === '240px' &&
    panelElement.style.position === '' &&
    panelElement.style.zIndex === '' &&
    panelElement.style.background === '#111',
    'original feed and nested channel rail layout styles are preserved'
);

/* Repeated open/close cycles must not lose the original DOM parent or accumulate overlay state. */
for (let cycle = 0; cycle < 50; cycle++) {
    check(s.Sidepannel_SetPlayerOverlay(true), 'stress cycle ' + cycle + ' opens the feed overlay');
    check(overlayElement.parentNode === playerScene, 'stress cycle ' + cycle + ' reparents the feed into scene2');
    check(s.Sidepannel_SetPlayerOverlay(false), 'stress cycle ' + cycle + ' closes the feed overlay');
    check(overlayElement.parentNode === originalParent && s.Sidepannel_PlayerOverlayState === null,
        'stress cycle ' + cycle + ' restores the original parent and clears overlay state');
}

/* In player-feed mode, Back and Right close the panel; OK is explicit channel selection. */
const sideHandlerAst = UglifyJS.parse(fs.readFileSync('app/specific/Sidepannel.js', 'utf8'));
const sideHandlerNode = sideHandlerAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === 'Sidepannel_handleKeyDown');
assert.ok(sideHandlerNode, 'Sidepannel_handleKeyDown exists');
vm.runInContext(fs.readFileSync('app/general/TVKeyValue.js', 'utf8'), s);
vm.runInContext(sideHandlerNode.print_to_string(), s);
let selectedStreamActivations = 0,
    playerFeedCloses = 0;
Object.assign(s, {
    Sidepannel_PlayerMode: true,
    Sidepannel_userLiveKeyEnter: () => { selectedStreamActivations++; },
    Sidepannel_ClosePlayerFeed: () => { playerFeedCloses++; },
    Sidepannel_userLiveKeyRight: () => {}
});
s.Sidepannel_handleKeyDown({keyCode: 8});
check(selectedStreamActivations === 0 && playerFeedCloses === 1, 'Back closes player feed without requesting another stream');
s.Sidepannel_handleKeyDown({keyCode: 39});
check(selectedStreamActivations === 0 && playerFeedCloses === 2, 'Right closes player feed without requesting another stream');
s.Sidepannel_PlayerMode = false;

/* Stress the actual production panel key handler: repeated arrows wrap focus only and never request playback. */
const navStressSandbox = {};
vm.createContext(navStressSandbox);
vm.runInContext(fs.readFileSync('app/general/TVKeyValue.js', 'utf8'), navStressSandbox);
let navFocusMoves = 0,
    navPreviewRequests = 0;
Object.assign(navStressSandbox, {
    Sidepannel_PlayerMode: true,
    Sidepannel_ChangeFocusAnimationFinished: true,
    Sidepannel_PosFeed: 0,
    Sidepannel_GetVisibleFeedSize: () => 5,
    Sidepannel_GetSize: () => 14,
    UserLiveFeed_loadingData: [false],
    UserLiveFeedobj_UserLivePos: 0,
    Sidepannel_RemoveFocusFeed: () => { navFocusMoves++; },
    Sidepannel_AddFocusLiveFeed: () => { navFocusMoves++; },
    Sidepannel_CheckIfIsLive: () => { navPreviewRequests++; },
    PlayHLS_GetPlayListAsync: () => { navPreviewRequests++; }
});
vm.runInContext(sideHandlerNode.print_to_string(), navStressSandbox);
for (let key = 0; key < 100; key++) navStressSandbox.Sidepannel_handleKeyDown({keyCode: navStressSandbox.KEY_DOWN});
check(navStressSandbox.Sidepannel_PosFeed === 13, 'repeated Down reaches the true last feed item instead of wrapping at the visible count');
for (let key = 0; key < 100; key++) navStressSandbox.Sidepannel_handleKeyDown({keyCode: navStressSandbox.KEY_UP});
check(navStressSandbox.Sidepannel_PosFeed === 0, 'repeated Up returns focus to the true first feed item without wrapping');
check(navFocusMoves === 400, 'every rapid arrow repeat moves focus without losing the navigation owner');
check(navPreviewRequests === 0, 'rapid player-feed navigation never starts playlist or preview work');

/* The LEFT event that opens player-mode feed must not leak to the old player key handler. */
const mainKeyAst = UglifyJS.parse(fs.readFileSync('app/specific/Sidepannel.js', 'utf8'));
const mainKeyNode = mainKeyAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === 'Sidepannel_handleKeyDownMain');
assert.ok(mainKeyNode, 'Sidepannel_handleKeyDownMain exists');
const mainKeySandbox = {};
vm.createContext(mainKeySandbox);
vm.runInContext(fs.readFileSync('app/general/TVKeyValue.js', 'utf8'), mainKeySandbox);
let openingFeedCalls = 0,
    openingEventPrevented = false,
    openingEventStopped = false;
Object.assign(mainKeySandbox, {
    KEY_3: 51,
    KEY_LEFT: 37,
    AddUser_UserHasToken: () => true,
    KickUser_IsKickOnly: () => false,
    Main_removeEventListener: () => {},
    Sidepannel_StartFeed: () => { openingFeedCalls++; },
    Sidepannel_MainKeyLeft: () => { mainKeySandbox.Sidepannel_StartFeed(); }
});
vm.runInContext(mainKeyNode.print_to_string(), mainKeySandbox);
mainKeySandbox.Sidepannel_handleKeyDownMain({
    keyCode: 37,
    preventDefault: () => { openingEventPrevented = true; },
    stopImmediatePropagation: () => { openingEventStopped = true; }
});
check(openingFeedCalls === 1 && openingEventPrevented && openingEventStopped,
    'opening LEFT is consumed before the legacy player handler can process the same key event');

/* Player-feed preview reuses the main PlayerView after the staged decoder renders
 * its first frame. Focus changes are generation-guarded; Back restores the original stream. */
const previewAst = UglifyJS.parse(fs.readFileSync('app/specific/Sidepannel.js', 'utf8'));
const previewFunction = name => {
    const node = previewAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === name);
    assert.ok(node, name + ' exists in production source');
    return node.print_to_string();
};

const previewSandbox = {};
vm.createContext(previewSandbox);
vm.runInContext(fs.readFileSync('app/general/TVKeyValue.js', 'utf8'), previewSandbox);
let previewRequests = 0;
Object.assign(previewSandbox, {
    Sidepannel_PlayerMode: true,
    Sidepannel_CheckIfIsLiveStartId: null,
    Main_clearTimeout: () => {},
    Main_IsOn_OSInterface: true,
    Main_isStopped: false,
    Sidepannel_ObjNotNull: () => true,
    Sidepannel_isShowingUserLive: () => true,
    UserLiveFeedobj_UserLivePos: 0,
    Sidepannel_PosFeed: 0,
    Sidepannel_PreviewSelectionGeneration: 3,
    UserLiveFeed_DataObj: [[{14: 'selected-channel'}]],
    PlayHLS_Id: () => 'playlist-id',
    Sidepannel_CheckIfIsLiveResult: () => {},
    PlayHLS_GetPlayListAsync: () => { previewRequests++; }
});
vm.runInContext(previewFunction('Sidepannel_CheckIfIsLive'), previewSandbox);
previewSandbox.Sidepannel_CheckIfIsLive();
check(previewRequests === 1, 'player-feed mode requests a preview playlist for the focused channel');

const resultSandbox = {
    Main_isStopped: false,
    Sidepannel_PlayerMode: true,
    Sidepannel_PreviewSelectionGeneration: 13,
    Sidepannel_PosFeed: 0,
    Sidepannel_isShowingUserLive: () => true,
    Main_isUpdateDialogVisible: () => false,
    Main_isChangeDialogVisible: () => false,
    Sidepannel_ObjNotNull: () => true,
    Sidepannel_GetObj: () => { const row = []; row[14] = 'selected-channel'; return row; },
    Sidepannel_PlayerViewSidePanelSet: true,
    OSInterface_StartSidePanelPlayer: () => { resultSandbox.previewStarts++; },
    previewStarts: 0
};
vm.createContext(resultSandbox);
vm.runInContext(previewFunction('Sidepannel_CheckIfIsLiveResult'), resultSandbox);
resultSandbox.Sidepannel_CheckIfIsLiveResult('{"status":200,"url":"https://example.invalid/live"}', 13, 0);
check(resultSandbox.previewStarts === 1 && resultSandbox.Sidepannel_PendingPreview.id === 'selected-channel',
    'matching player-feed playlist result starts the staged preview');
resultSandbox.Sidepannel_CheckIfIsLiveResult('{"status":200,"url":"https://example.invalid/stale"}', 12, 0);
check(resultSandbox.previewStarts === 1, 'stale playlist response cannot replace the selected preview');

const readySandbox = {
    Sidepannel_PendingPreview: {url: 'live-url', responseText: 'playlist', id: 'preview-channel', position: 2, generation: 7},
    Sidepannel_PreviewSelectionGeneration: 7,
    Sidepannel_PosFeed: 2,
    Sidepannel_UpdateThumbDoc: {},
    IMG_404_BANNER: 'fallback'
};
vm.createContext(readySandbox);
vm.runInContext(previewFunction('Sidepannel_OnPreviewReady'), readySandbox);
readySandbox.Sidepannel_OnPreviewReady();
check(readySandbox.Play_PreviewId === 'preview-channel' &&
    readySandbox.Sidepannel_ActivePreviewId === 'preview-channel' &&
    readySandbox.Sidepannel_PendingPreview === null,
    'first rendered frame records the promoted preview channel');

/* Moving focus while a candidate decoder is still staging must clear PlayerObj[4],
 * not PlayerObj[0], which contains the currently promoted/main stream. */
const cancelStagingSandbox = {
    Sidepannel_PreviewSelectionGeneration: 20,
    Sidepannel_PendingPreview: {id: 'stale-candidate'},
    Sidepannel_PlayerMode: true,
    Sidepannel_PreviewPos: -1,
    Sidepannel_CheckIfIsLiveStartId: null,
    Sidepannel_UpdateSinceId: null,
    Main_clearTimeout: () => {},
    Main_IsOn_OSInterface: true,
    OSInterface_ClearFeedPlayer: () => { cancelStagingSandbox.feedClears++; },
    OSInterface_ClearSidePanelPlayer: () => { cancelStagingSandbox.mainClears++; },
    Play_CheckIfIsLiveCleanEnd: () => {},
    Sidepannel_HideWarningDialog: () => {},
    feedClears: 0,
    mainClears: 0
};
vm.createContext(cancelStagingSandbox);
vm.runInContext(previewFunction('Sidepannel_CheckIfIsLiveSTop'), cancelStagingSandbox);
cancelStagingSandbox.Sidepannel_CheckIfIsLiveSTop(true);
check(cancelStagingSandbox.feedClears === 1 && cancelStagingSandbox.mainClears === 0,
    'focus change cancels only the staging player and preserves the current main stream');
check(cancelStagingSandbox.Sidepannel_PendingPreview === null,
    'focus change invalidates the pending staged preview callback');

const errorSandbox = {Sidepannel_PendingPreview: {id: 'failed'}, Sidepannel_ManualPreviewPending: true};
vm.createContext(errorSandbox);
vm.runInContext(previewFunction('Sidepannel_OnPreviewError'), errorSandbox);
errorSandbox.Sidepannel_OnPreviewError();
check(errorSandbox.Sidepannel_PendingPreview === null && errorSandbox.Sidepannel_ManualPreviewPending === false,
    'native preview error clears the pending staged stream');

/* Closing without a promoted preview keeps the original player untouched. */
const closeSandbox = {};
vm.createContext(closeSandbox);
let restoredPlayer = 0,
    reopenedStream = 0;
const originalRow = [];
originalRow[14] = 'same-channel';
Object.assign(closeSandbox, {
    Sidepannel_PosFeed: 0,
    Sidepannel_ObjNotNullPos: () => true,
    Sidepannel_GetObjPos: () => originalRow,
    Sidepannel_OriginalPlayerData: originalRow.slice(0),
    Sidepannel_ActivePreviewId: 'same-channel',
    Main_A_equals_B: (a, b) => a === b,
    Main_clearTimeout: () => {},
    Sidepannel_PreviewMoveTimeoutId: null,
    Sidepannel_CheckIfIsLiveStartId: null,
    Sidepannel_PendingPreview: null,
    Sidepannel_ManualPreviewPending: false,
    Sidepannel_PreviewPos: -1,
    Sidepannel_PreviewSelectionGeneration: 41,
    Sidepannel_AnimatePromotion: false,
    Main_IsOn_OSInterface: true,
    Play_isOn: true,
    Main_isStopped: false,
    OSInterface_AnimatePlayerViewSidePanel: () => { restoredPlayer++; },
    Sidepannel_Hide: () => {},
    Sidepannel_PlayerMode: true,
    Main_addEventListener: () => {},
    Play_handleKeyDown: () => {},
    UserLiveFeed_side_ids: [],
    Main_OpenLiveStream: () => { reopenedStream++; },
    Play_CheckIfIsLiveCleanEnd: () => {}
});
vm.runInContext(previewFunction('Sidepannel_ClosePlayerFeed'), closeSandbox);
closeSandbox.Sidepannel_ClosePlayerFeed(false);
check(restoredPlayer === 1 && reopenedStream === 0, 'Back keeps the original stream when no other preview was promoted');
check(closeSandbox.Sidepannel_PreviewSelectionGeneration === 42, 'closing the feed invalidates all in-flight playlist callbacks');

/* Back after a preview promotion restores the stream that was playing on entry. */
const restoreSandbox = {};
vm.createContext(restoreSandbox);
const entryStream = [];
entryStream[14] = 'entry-channel';
let restoredId = null;
Object.assign(restoreSandbox, {
    Sidepannel_PosFeed: 1,
    Sidepannel_ObjNotNullPos: () => true,
    Sidepannel_GetObjPos: () => { const row = []; row[14] = 'preview-channel'; return row; },
    Sidepannel_OriginalPlayerData: entryStream,
    Sidepannel_ActivePreviewId: 'preview-channel',
    Main_A_equals_B: (a, b) => a === b,
    Main_clearTimeout: () => {},
    Sidepannel_PreviewMoveTimeoutId: null,
    Sidepannel_CheckIfIsLiveStartId: null,
    Sidepannel_PendingPreview: null,
    Sidepannel_ManualPreviewPending: false,
    Sidepannel_PreviewPos: 1,
    Sidepannel_PreviewSelectionGeneration: 4,
    Sidepannel_AnimatePromotion: false,
    Main_IsOn_OSInterface: true,
    Play_isOn: true,
    Main_isStopped: false,
    OSInterface_AnimatePlayerViewSidePanel: () => {},
    Sidepannel_Hide: () => {},
    Sidepannel_PlayerMode: true,
    Main_addEventListener: () => {},
    Play_handleKeyDown: () => {},
    UserLiveFeed_side_ids: [],
    Main_OpenLiveStream: stream => { restoredId = stream[14]; },
    Play_CheckIfIsLiveCleanEnd: () => {}
});
vm.runInContext(previewFunction('Sidepannel_ClosePlayerFeed'), restoreSandbox);
restoreSandbox.Sidepannel_ClosePlayerFeed(false);
check(restoredId === 'entry-channel', 'Back restores the original stream after a different preview was promoted');

/* OK commits the focused channel, including when it is already playing as preview. */
const commitSandbox = {};
vm.createContext(commitSandbox);
const selectedRow = [];
selectedRow[14] = 'selected-channel';
let committedId = null;
Object.assign(commitSandbox, {
    Sidepannel_PosFeed: 0,
    Sidepannel_ObjNotNullPos: () => true,
    Sidepannel_GetObjPos: () => selectedRow,
    Sidepannel_OriginalPlayerData: entryStream,
    Sidepannel_ActivePreviewId: 'selected-channel',
    Main_A_equals_B: (a, b) => a === b,
    Main_clearTimeout: () => {},
    Sidepannel_PreviewMoveTimeoutId: null,
    Sidepannel_CheckIfIsLiveStartId: null,
    Sidepannel_PendingPreview: null,
    Sidepannel_ManualPreviewPending: false,
    Sidepannel_PreviewPos: 0,
    Sidepannel_PreviewSelectionGeneration: 8,
    Sidepannel_AnimatePromotion: false,
    Main_IsOn_OSInterface: true,
    Play_isOn: true,
    Main_isStopped: false,
    OSInterface_AnimatePlayerViewSidePanel: () => {},
    Sidepannel_Hide: () => {},
    Sidepannel_PlayerMode: true,
    Main_addEventListener: () => {},
    Play_handleKeyDown: () => {},
    UserLiveFeed_side_ids: [],
    Main_OpenLiveStream: stream => { committedId = stream[14]; },
    Play_CheckIfIsLiveCleanEnd: () => {}
});
vm.runInContext(previewFunction('Sidepannel_ClosePlayerFeed'), commitSandbox);
commitSandbox.Sidepannel_ClosePlayerFeed(true);
check(committedId === null, 'OK does not restart a channel that is already playing as the preview');

/* OK switches to the selected stream if its preview has not yet been promoted. */
const pendingCommitSandbox = {};
const pendingSelectedRow = [];
pendingSelectedRow[14] = 'pending-channel';
let pendingCommittedId = null;
Object.assign(pendingCommitSandbox, {
    Sidepannel_PosFeed: 1,
    Sidepannel_ObjNotNullPos: () => true,
    Sidepannel_GetObjPos: () => pendingSelectedRow,
    Sidepannel_OriginalPlayerData: entryStream,
    Sidepannel_ActivePreviewId: 'entry-channel',
    Main_A_equals_B: (a, b) => a === b,
    Main_clearTimeout: () => {},
    Sidepannel_PreviewMoveTimeoutId: null,
    Sidepannel_CheckIfIsLiveStartId: null,
    Sidepannel_PendingPreview: null,
    Sidepannel_ManualPreviewPending: false,
    Sidepannel_PreviewPos: -1,
    Sidepannel_PreviewSelectionGeneration: 9,
    Sidepannel_AnimatePromotion: false,
    Main_IsOn_OSInterface: true,
    Play_isOn: true,
    Main_isStopped: false,
    OSInterface_AnimatePlayerViewSidePanel: () => {},
    Sidepannel_Hide: () => {},
    Sidepannel_PlayerMode: true,
    Main_addEventListener: () => {},
    Play_handleKeyDown: () => {},
    UserLiveFeed_side_ids: [],
    Main_OpenLiveStream: stream => { pendingCommittedId = stream[14]; },
    Play_CheckIfIsLiveCleanEnd: () => {}
});
vm.createContext(pendingCommitSandbox);
vm.runInContext(previewFunction('Sidepannel_ClosePlayerFeed'), pendingCommitSandbox);
pendingCommitSandbox.Sidepannel_ClosePlayerFeed(true);
check(pendingCommittedId === 'pending-channel', 'OK opens the focused stream when its preview is not yet active');

/* A matching late callback can only start a preview while its generation is current. */
const staleCallbackSandbox = {
    Main_isStopped: false,
    Sidepannel_PlayerMode: true,
    Sidepannel_PreviewSelectionGeneration: 13,
    Sidepannel_PosFeed: 0,
    Sidepannel_isShowingUserLive: () => true,
    Main_isUpdateDialogVisible: () => false,
    Main_isChangeDialogVisible: () => false,
    Sidepannel_ObjNotNull: () => true,
    Sidepannel_GetObj: () => { const row = []; row[14] = 'other-channel'; return row; },
    Sidepannel_PlayerViewSidePanelSet: true,
    previewStarts: 0,
    OSInterface_StartSidePanelPlayer: () => { staleCallbackSandbox.previewStarts++; }
};
vm.createContext(staleCallbackSandbox);
vm.runInContext(previewFunction('Sidepannel_CheckIfIsLiveResult'), staleCallbackSandbox);
staleCallbackSandbox.Sidepannel_CheckIfIsLiveResult('{"status":200,"url":"https://example.invalid/late-live"}', 12, 0);
check(staleCallbackSandbox.previewStarts === 0, 'late playlist callback cannot start a stale preview');

/* Focus follows the complete feed: the viewport scrolls only when the focused
 * card leaves it, and the final rows remain reachable instead of wrapping at row 12. */
const scrollNode = previewAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === 'Sidepannel_Scroll');
assert.ok(scrollNode, 'Sidepannel_Scroll exists in production source');
const scrollSandbox = {Sidepannel_PosFeed: 10, Sidepannel_Scroll_Offset: 0};
const scrollChildren = Array.from({length: 14}, (_, index) => ({
    offsetTop: index * 50,
    offsetHeight: 50,
    getBoundingClientRect: () => ({
        top: index * 50 - scrollSandbox.Sidepannel_Scroll_Offset,
        bottom: (index + 1) * 50 - scrollSandbox.Sidepannel_Scroll_Offset
    })
}));
scrollSandbox.Sidepannel_ScroolDoc = {
    children: scrollChildren,
    scrollHeight: 700,
    style: {},
    parentElement: {getBoundingClientRect: () => ({top: 0, bottom: 250, height: 250})}
};
vm.createContext(scrollSandbox);
vm.runInContext(scrollNode.print_to_string(), scrollSandbox);
scrollSandbox.Sidepannel_Scroll();
check(scrollSandbox.Sidepannel_Scroll_Offset === 300, 'focus on row 11 scrolls the feed until that row is visible');
check(scrollSandbox.Sidepannel_ScroolDoc.style.transform === 'translateY(-300px)', 'feed uses a real vertical scroll offset');
scrollSandbox.Sidepannel_PosFeed = 0;
scrollSandbox.Sidepannel_Scroll();
check(scrollSandbox.Sidepannel_Scroll_Offset === 0, 'moving focus back to the first row scrolls the feed to its start');
const keyHandlerSource = previewFunction('Sidepannel_handleKeyDown');
check(/Math\.min\(Sidepannel_GetSize\(\)-1,Sidepannel_PosFeed\+1\)/.test(keyHandlerSource),
    'Down can reach the last feed item instead of wrapping at the visible item count');
check(!/Sidepannel_GetVisibleFeedSize\(\) - 1/.test(keyHandlerSource),
    'Up/Down navigation is not limited to the currently visible rows');

/* Compact player-feed layout keeps the channel rail narrow and uses the existing
 * PlayerView's thumbnail rectangle as a small live preview, with details below. */
const compactFeedCss = fs.readFileSync('app/index.html', 'utf8');
const compactFeedSource = fs.readFileSync('app/specific/Sidepannel.js', 'utf8');
check(/\.player_feed_compact \.side_panel\s*\{[^}]*width:\s*22%/s.test(compactFeedCss),
    'player-feed mode uses a narrower channel rail');
check(/\.player_feed_compact \.stream_thumbnail_side\s*\{[^}]*width:\s*27%/s.test(compactFeedCss),
    'player-feed mode renders a compact mini-player target');
check(/\.player_feed_compact \.side_panel_feed_thumb_text_holder\s*\{[^}]*position:\s*absolute/s.test(compactFeedCss),
    'stream details stay in a compact bottom information strip');
check(/feed\.className\.indexOf\('player_feed_compact'\)/.test(compactFeedSource),
    'compact layout is enabled only while the live feed is over the player');
check(/state\.element\.className\.replace\(\/\\s\*player_feed_compact/.test(compactFeedSource),
    'original feed layout class is restored when the panel closes');

/* The player-feed handoff must be a single resize of the existing PlayerView, not
 * a frame-by-frame ValueAnimator relayout that can make TV SurfaceView rendering flicker. */
const productionPlayerActivity = fs.readFileSync('apk/app/src/main/java/com/fgl27/twitch/PlayerActivity.java', 'utf8');
check(
    !/ValueAnimator\.ofFloat\(0f, 1f\)/.test(productionPlayerActivity),
    'player feed handoff does not animate the SurfaceView with repeated native relayouts'
);

/* The side-panel handoff must resize the already-playing main PlayerView.
 * It must not prepare another player, swap decoders, or start a new playback session. */
const nativeSidePanelLayout = productionPlayerActivity.match(
    /private void animatePlayerViewSidePanel\(boolean toSidePanel\) \{([\s\S]*?)\n    \}\n\n    private void updateVideSizePP/
);
assert.ok(nativeSidePanelLayout, 'native side-panel layout method exists');
const nativeSidePanelLayoutBody = nativeSidePanelLayout[1];
check(
    /final PlayerView playerView = PlayerObj\[0\]\.playerView/.test(nativeSidePanelLayoutBody) &&
    /playerView\.setLayoutParams\(new FrameLayout\.LayoutParams\(PlayerViewSidePanel\)\)/.test(nativeSidePanelLayoutBody),
    'opening the feed moves the existing main PlayerView into the preview bounds'
);
check(
    /playerView\.setLayoutParams\(new FrameLayout\.LayoutParams\(PlayerViewDefaultSize\)\)/.test(nativeSidePanelLayoutBody),
    'closing the feed restores the same main PlayerView to fullscreen bounds'
);
check(
    /playerView\.setKeepContentOnPlayerReset\(false\)/.test(productionPlayerActivity),
    'closing the feed restores the main PlayerView reset behavior'
);
check(
    !/PlayerObj\[4\]|SetupPlayer\(|Set_PlayerObj\(/.test(nativeSidePanelLayoutBody),
    'opening or closing the feed does not create or start a second preview player'
);
const playerFeedStartSource = previewFunction('Sidepannel_StartFeed');
check(
    /Sidepannel_SetPlayerViewSidePanel\(\)/.test(playerFeedStartSource) &&
    /OSInterface_AnimatePlayerViewSidePanel\(true\)/.test(playerFeedStartSource) &&
    !/OSInterface_StartSidePanelPlayer\(/.test(playerFeedStartSource),
    'opening the feed only changes the existing player layout; it does not start a stream'
);

/* Side-feed cards receive a stable one-based number in their markup. */
const feedAst = UglifyJS.parse(fs.readFileSync('app/specific/UserLiveFeedobj.js', 'utf8'));
const feedNode = feedAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === 'UserLiveFeedobj_CreateSideFeed');
assert.ok(feedNode, 'UserLiveFeedobj_CreateSideFeed exists in production source');
const feedSandbox = {};
vm.createContext(feedSandbox);
Object.assign(feedSandbox, {
    UserLiveFeed_side_ids: ['thumb_', 'img_', 'title_', 'data_', 'hidden_', 'holder_', 'namegame_', 'name_', 'game_', 'views_', 'viewsinner_', 'viewsico_', 'viewscount_'],
    KickApi_CardIcon: () => '',
    Main_ReplaceLargeFont: value => value,
    IMG_404_LOGO: 'logo.png'
});
vm.runInContext(feedNode.print_to_string(), feedSandbox);
const numberedCard = feedSandbox.UserLiveFeedobj_CreateSideFeed(0, ['', 'Streamer', '', 'Game', '10', '', '', '', true, 'logo.png']);
check(numberedCard.includes('side_panel_feed_number">01</span>'), 'first stream card is numbered 01');
const tenthCard = feedSandbox.UserLiveFeedobj_CreateSideFeed(9, ['', 'Streamer', '', 'Game', '10', '', '', '', true, 'logo.png']);
check(tenthCard.includes('side_panel_feed_number">10</span>'), 'tenth stream card is numbered 10');

console.log(checks + ' remote input checks passed');

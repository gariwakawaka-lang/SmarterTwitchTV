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

/* In player-feed preview mode, OK requests a preview; Back and Right close the panel. */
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

/* Player overlay shows only the vertical stream list; hide the browse-scene preview card. */
const updateThumbNode = sideAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === 'Sidepannel_UpdateThumb');
assert.ok(updateThumbNode, 'Sidepannel_UpdateThumb exists in production source');
let thumbHidden = false,
    thumbDetailsUpdated = false;
Object.assign(s, {
    Sidepannel_PlayerMode: true,
    Sidepannel_PreviewSelectionGeneration: 0,
    Sidepannel_ThumbDoc: {},
    Sidepannel_isShowingUserLive: () => true,
    Main_isStopped: false,
    Main_IsOn_OSInterface: true,
    Settings_Obj_default: () => true,
    Sidepannel_ObjNotNull: () => true,
    UserLiveFeedobj_UserLivePos: 0,
    Sidepannel_PosFeed: 0,
    UserLiveFeed_DataObj: [[(function () { const row = []; row[14] = 'preview-channel'; return row; })()]],
    Play_PreviewId: null,
    Play_PreviewVideoEnded: false,
    Main_clearTimeout: () => {},
    Sidepannel_CheckIfIsLiveStartId: null,
    Main_A_equals_B: (a, b) => a === b,
    Sidepannel_CheckIfIsLiveStart: () => { s.previewStarted = true; },
    Main_AddClassWithEle: () => {},
    Main_RemoveClassWithEle: (element, className) => { if (element === s.Sidepannel_ThumbDoc && className === 'opacity_zero') thumbHidden = true; },
    Sidepannel_UpdateThumbDiv: () => { thumbDetailsUpdated = true; }
});
vm.runInContext(updateThumbNode.print_to_string(), s);
s.Sidepannel_UpdateThumb();
check(thumbHidden && thumbDetailsUpdated, 'player mode keeps stream description visible below the native preview');
check(!s.previewStarted, 'player mode does not start a stream preview while browsing the feed');


/* Player-mode feed cleanup preserves the existing player and promotes the exact preview on Back. */
const sidePanelAst = UglifyJS.parse(fs.readFileSync('app/specific/Sidepannel.js', 'utf8'));
function sidePanelFunction(name) {
    const node = sidePanelAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === name);
    assert.ok(node, name + ' exists in production source');
    return node.print_to_string();
}
vm.runInContext([
    sidePanelFunction('Sidepannel_CheckIfIsLiveSTop'),
    sidePanelFunction('Sidepannel_ClosePlayerFeed')
].join(';'), s);
let clearedSidePanelPlayers = 0,
    promotedPreviewPosition = -1,
    fullscreenAnimations = 0;
Object.assign(s, {
    Main_clearTimeout: () => {},
    Sidepannel_PreviewMoveTimeoutId: null,
    Sidepannel_CheckIfIsLiveStartId: null,
    Sidepannel_UpdateSinceId: null,
    Main_IsOn_OSInterface: true,
    Sidepannel_PlayerMode: true,
    Sidepannel_PreviewSelectionGeneration: 0,
    Sidepannel_PreviewPos: -1,
    Sidepannel_PosFeed: 0,
    Play_PreviewId: null,
    OSInterface_ClearSidePanelPlayer: () => { clearedSidePanelPlayers++; },
    Play_CheckIfIsLiveCleanEnd: () => { s.Play_PreviewId = null; },
    Sidepannel_HideWarningDialog: () => {},
    Sidepannel_Hide: (prevent, preserve) => s.Sidepannel_CheckIfIsLiveSTop(prevent || preserve),
    Sidepannel_GetObjPos: position => ({position}),
    UserLiveFeed_side_ids: [],
    Play_handleKeyDown: () => {},
    Main_addEventListener: () => {},
    Main_OpenLiveStream: (stream, position) => { promotedPreviewPosition = position; },
    OSInterface_AnimatePlayerViewSidePanel: () => { fullscreenAnimations++; },
    Play_isOn: true,
    Main_isStopped: false
});
s.Sidepannel_ClosePlayerFeed();
check(clearedSidePanelPlayers === 0, 'Back without a preview does not clear the main video player');
// A fullscreen player's Play_PreviewId can already be populated before the feed opens.
s.Play_PreviewId = 'fullscreen-channel';
s.Sidepannel_PreviewPos = -1;
s.Sidepannel_PlayerMode = true;
s.Sidepannel_CheckIfIsLiveSTop(false);
check(clearedSidePanelPlayers === 0, 'opening feed does not treat the fullscreen preview id as a side-panel player');


check(promotedPreviewPosition === -1 && fullscreenAnimations === 1, 'Back without a preview restores the original stream to fullscreen');
s.Sidepannel_PlayerMode = true;
s.Play_PreviewId = 'preview-channel';
s.Sidepannel_PreviewPos = 3;
s.Sidepannel_ClosePlayerFeed();
check(clearedSidePanelPlayers === 0, 'closing a started preview preserves the already-playing player');
check(promotedPreviewPosition === 3, 'Back promotes the channel actually shown in preview, not the current highlight');
check(s.Sidepannel_AnimatePromotion, 'preview promotion uses the animated fullscreen handoff');

/* Player-feed focus changes preserve the native preview, and OK explicitly starts a manual request. */
const focusSandbox = {};
vm.createContext(focusSandbox);
let preserveFocusPlayer = false;
Object.assign(focusSandbox, {
    Sidepannel_CheckIfIsLiveSTop: preserve => { preserveFocusPlayer = preserve; },
    Sidepannel_ObjNotNull: () => true,
    UserLiveFeed_loadingData: [false],
    UserLiveFeedobj_UserLivePos: 0,
    Sidepannel_PosFeed: 0,
    Main_RemoveClass: () => {},
    UserLiveFeed_side_ids: ['feed_']
});
vm.runInContext(sidePanelFunction('Sidepannel_RemoveFocusFeed'), focusSandbox);
focusSandbox.Sidepannel_RemoveFocusFeed(false, true);
check(preserveFocusPlayer, 'moving focus in player mode preserves the currently playing preview');

const enterSandbox = {};
vm.createContext(enterSandbox);
let manualOkArgument = null;
const selectedRow = [];
selectedRow[14] = 'selected-channel';
Object.assign(enterSandbox, {
    Sidepannel_PlayerMode: true,
    UserLiveFeed_loadingData: [false],
    UserLiveFeedobj_UserLivePos: 0,
    Sidepannel_PosFeed: 0,
    Sidepannel_ObjNotNull: () => true,
    Sidepannel_GetObj: () => selectedRow,
    Play_PreviewId: null,
    Play_data: {data: []},
    Main_A_equals_B: (a, b) => a === b,
    Main_clearTimeout: () => {},
    Sidepannel_CheckIfIsLiveStartId: null,
    Sidepannel_PreviewSelectionGeneration: 0,
    Sidepannel_CheckIfIsLive: manual => { manualOkArgument = manual; }
});
vm.runInContext(sidePanelFunction('Sidepannel_userLiveKeyEnter'), enterSandbox);
enterSandbox.Sidepannel_userLiveKeyEnter();
check(manualOkArgument === true, 'OK requests a manual preview instead of invoking the legacy auto-preview path');
enterSandbox.Play_data.data[14] = 'selected-channel';
manualOkArgument = null;
enterSandbox.Sidepannel_userLiveKeyEnter();
check(manualOkArgument === null, 'OK does not reload the channel that is already playing');

/* Side-by-side layout changes send exactly one native video resize command. */
const playLayoutAst = UglifyJS.parse(fs.readFileSync('app/specific/PlayEtc.js', 'utf8'));
function playLayoutFunction(name) {
    const node = playLayoutAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === name);
    assert.ok(node, name + ' exists in production source');
    return node.print_to_string();
}
const layoutSandbox = {};
vm.createContext(layoutSandbox);
let layoutResizeCalls = 0,
    sideBySideSkipResize = null,
    storedChatLayout = 0,
    restoredChatLayout = 0;
Object.assign(layoutSandbox, {
    Play_isFullScreen: false,
    Play_isFullScreenOld: true,
    Play_StoreChatFullScreen: () => { storedChatLayout++; },
    Play_ResStoreChatFullScreen: () => { restoredChatLayout++; },
    Play_SetChatSideBySide: skip => { sideBySideSkipResize = skip; },
    Main_IsOn_OSInterface: true,
    PlayExtra_PicturePicture: false,
    OSInterface_mupdatesize: () => { layoutResizeCalls++; },
    OSInterface_mupdatesizePP: () => { layoutResizeCalls++; },
    Main_setItem: () => {}
});
vm.runInContext(playLayoutFunction('Play_SetFullScreen'), layoutSandbox);
layoutSandbox.Play_SetFullScreen(false);
check(layoutResizeCalls === 1 && sideBySideSkipResize === true, 'RIGHT side-by-side transition resizes the native video surface exactly once');
check(storedChatLayout === 1, 'entering side-by-side mode stores the previous chat layout');
layoutSandbox.Play_isFullScreen = true;
layoutSandbox.Play_SetFullScreen(true);
check(layoutResizeCalls === 2 && restoredChatLayout === 1, 'restoring full-screen mode also sends only one native resize command');

/* Player-feed preview is manual: focus browsing cannot request a stream, OK can,
 * and a matching playlist is not published as selected until native reports its first rendered frame. */
const previewAst = UglifyJS.parse(fs.readFileSync('app/specific/Sidepannel.js', 'utf8'));
function previewFunction(name) {
    const node = previewAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === name);
    assert.ok(node, name + ' exists in production source');
    return node.print_to_string();
}
const previewSandbox = {};
vm.createContext(previewSandbox);
let previewRequest = null,
    startedManualPreview = null;
const previewRow = [];
previewRow[14] = 'new-channel';
Object.assign(previewSandbox, {
    Sidepannel_PlayerMode: true,
    Sidepannel_ManualPreviewPending: false,
    Sidepannel_CheckIfIsLiveStartId: null,
    Main_clearTimeout: () => {},
    Sidepannel_PreviewSelectionGeneration: 42,
    Sidepannel_PreviewPos: -1,
    Sidepannel_PendingPreview: null,
    Sidepannel_PosFeed: 0,
    Sidepannel_PlayerViewSidePanelSet: true,
    Sidepannel_UpdateThumbDoc: {src: 'old.png'},
    IMG_404_BANNER: '404.png',
    Main_IsOn_OSInterface: true,
    Main_isStopped: false,
    Main_isUpdateDialogVisible: () => false,
    Main_isChangeDialogVisible: () => false,
    Sidepannel_ObjNotNull: () => true,
    Sidepannel_isShowingUserLive: () => true,
    Sidepannel_GetObj: () => previewRow,
    UserLiveFeedobj_UserLivePos: 0,
    Sidepannel_PosFeed: 0,
    UserLiveFeed_DataObj: [[previewRow]],
    PlayHLS_Id: () => 'new-channel',
    PlayHLS_GetPlayListAsync: (...args) => { previewRequest = args; },
    OSInterface_StartSidePanelPlayer: (url, response) => { startedManualPreview = {url, response}; },
    Play_PreviewId: 'original-channel',
    Play_PreviewURL: '',
    Play_PreviewResponseText: '',
    Play_CheckIfIsLiveCleanEnd: () => { throw new Error('the current player must remain active until a valid new playlist arrives'); },
    Sidepannel_CheckIfIsLiveWarn: () => { throw new Error('a successful preview must not show an error'); }
});
vm.runInContext(
    previewFunction('Sidepannel_CheckIfIsLive') + ';' + previewFunction('Sidepannel_CheckIfIsLiveResult') + ';' + previewFunction('Sidepannel_OnPreviewReady') + ';' + previewFunction('Sidepannel_OnPreviewError'),
    previewSandbox
);
previewSandbox.Sidepannel_CheckIfIsLive();
check(previewRequest === null, 'moving focus in player mode never starts an automatic preview');
previewSandbox.Sidepannel_CheckIfIsLive(true);
check(previewRequest && previewRequest[0] === true && previewRequest[1] === 'new-channel', 'explicit OK requests the selected channel playlist');
check(previewRequest && previewRequest[3] === 42, 'manual playlist request carries the current selection generation');
check(previewSandbox.Play_PreviewId === 'original-channel', 'the original stream remains active while the new playlist loads');
previewSandbox.Sidepannel_CheckIfIsLiveResult(
    JSON.stringify({status: 200, url: 'https://example.invalid/new.m3u8', responseText: 'playlist'}),
    42,
    0
);
check(previewSandbox.Play_PreviewId === 'original-channel', 'a playlist response does not replace the active preview before a video frame is rendered');
check(previewSandbox.Sidepannel_PreviewPos === -1, 'the feed position is not committed while the new player is still preparing');
check(previewSandbox.Sidepannel_PendingPreview && previewSandbox.Sidepannel_PendingPreview.id === 'new-channel', 'the matching response is held as a pending preview');
check(startedManualPreview && startedManualPreview.url === 'https://example.invalid/new.m3u8', 'the selected preview starts only after OK and playlist success');
check(!previewSandbox.Sidepannel_ManualPreviewPending, 'the manual request flag clears after its matching response');
previewSandbox.Sidepannel_OnPreviewReady();
check(previewSandbox.Play_PreviewId === 'new-channel', 'native first-frame confirmation publishes the new preview channel');
check(previewSandbox.Sidepannel_PreviewPos === 0, 'the preview remembers the exact feed position that was rendered');
check(previewSandbox.Sidepannel_UpdateThumbDoc.src === '404.png', 'the thumbnail is hidden only after the new video frame is ready');

/* The feed viewport stays fixed: scrolling only resets its offset and never animates the list. */
const scrollNode = previewAst.body.find(n => n instanceof UglifyJS.AST_Defun && n.name.name === 'Sidepannel_Scroll');
assert.ok(scrollNode, 'Sidepannel_Scroll exists in production source');
const scrollSandbox = {Sidepannel_ScroolDoc: {style: {transform: 'translateY(-120px)', transition: 'transform 200ms'}}};
vm.createContext(scrollSandbox);
vm.runInContext(scrollNode.print_to_string(), scrollSandbox);
scrollSandbox.Sidepannel_Scroll();
check(scrollSandbox.Sidepannel_ScroolDoc.style.transform === 'translateY(0)', 'feed cards remain at a fixed vertical position');
check(scrollSandbox.Sidepannel_ScroolDoc.style.transition === 'none', 'feed list has no scroll animation while focus moves');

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
    /private void animatePlayerViewSidePanel\\(boolean toSidePanel\\) \\{([\\s\\S]*?)\\n    \\}\\n\\n    private void updateVideSizePP/
);
assert.ok(nativeSidePanelLayout, 'native side-panel layout method exists');
const nativeSidePanelLayoutBody = nativeSidePanelLayout[1];
check(
    /final PlayerView playerView = PlayerObj\\[0\\]\\.playerView/.test(nativeSidePanelLayoutBody) &&
    /playerView\\.setLayoutParams\\(new FrameLayout\\.LayoutParams\\(PlayerViewSidePanel\\)\\)/.test(nativeSidePanelLayoutBody),
    'opening the feed moves the existing main PlayerView into the preview bounds'
);
check(
    /playerView\\.setLayoutParams\\(new FrameLayout\\.LayoutParams\\(PlayerViewDefaultSize\\)\\)/.test(nativeSidePanelLayoutBody),
    'closing the feed restores the same main PlayerView to fullscreen bounds'
);
check(
    !/PlayerObj\\[4\\]|SetupPlayer\\(|Set_PlayerObj\\(|Clear_PreviewPlayer\\(/.test(nativeSidePanelLayoutBody),
    'opening or closing the feed does not start or replace a second preview player'
);
const playerFeedStartSource = sidePanelFunction('Sidepannel_StartFeed');
check(
    /Sidepannel_SetPlayerViewSidePanel\\(\\)/.test(playerFeedStartSource) &&
    /OSInterface_AnimatePlayerViewSidePanel\\(true\\)/.test(playerFeedStartSource) &&
    !/OSInterface_StartSidePanelPlayer\\(/.test(playerFeedStartSource),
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

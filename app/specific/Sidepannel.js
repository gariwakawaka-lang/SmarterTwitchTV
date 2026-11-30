/*
 * Copyright (c) 2017–present Felipe de Leon <fglfgl27@gmail.com>
 *
 * This file is part of SmartTwitchTV <https://github.com/fgl27/SmartTwitchTV>
 *
 * SmartTwitchTV is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * SmartTwitchTV is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with SmartTwitchTV.  If not, see <https://github.com/fgl27/SmartTwitchTV/blob/master/LICENSE>.
 *
 */

//Spacing for release maker not trow errors from jshint
var Sidepannel_PosFeed = 0;
var Sidepannel_Sidepannel_Pos = 2;
var Sidepannel_Callback;
var Sidepannel_PlayerMode = false;
var Sidepannel_IsMain = true;

var Sidepannel_OffsetMovelTransform = 1;
var Sidepannel_FixdefaultMargin = 5;
//See en_USLang() for this values
var Sidepannel_MoveldefaultMargin;

var Sidepannel_FixDiv;
var Sidepannel_MovelDiv;
var Sidepannel_ScroolDoc;
var Sidepannel_Html;

var Sidepannel_Opt_holder;
var Sidepannel_scenefeed;
var Sidepannel_SidepannelDoc;
var Sidepannel_SidepannelInnerDoc;
var Sidepannel_SidepannelRow_0;
var Sidepannel_SidepannelLoadingDialog;
var Sidepannel_UpdateThumbDoc;
var Sidepannel_ThumbDoc;
var Sidepannel_LastRefreshDiv;
var Sidepannel_PosCounter;

var Sidepannel_ChangeFocusAnimationFinished = true;
var Sidepannel_ChangeFocusAnimationFast = false;
var Sidepannel_Positions = {};

var Sidepannel_AnimationTimeout = 200; //Same value as side_panel_holder_ani
var Sidepannel_PreviewMoveTimeoutId;
var Sidepannel_PreviewPos = -1;
var Sidepannel_ManualPreviewPending = false;
var Sidepannel_PendingPreview = null;
var Sidepannel_AnimatePromotion = false;
// Invalidates delayed preview work whenever the selected feed card changes.
var Sidepannel_PreviewSelectionGeneration = 0;
// The feed preview is promoted into the main PlayerView. Keep the stream that
// was playing when the panel opened so Back can restore it after a preview swap.
var Sidepannel_OriginalPlayerData = null;
var Sidepannel_ActivePreviewId = null;

/* The browsing scene is hidden while video plays. Reparent its existing feed overlay
 * into scene2 for player mode, then put it back exactly where it came from on close. */
var Sidepannel_PlayerOverlayState = null;
var Sidepannel_PlayerModeKeyGuard = null;

function Sidepannel_SetPlayerModeKeyGuard(enabled) {
    if (typeof Main_body === 'undefined' || !Main_body) return;

    if (!enabled) {
        if (Sidepannel_PlayerModeKeyGuard) {
            Main_body.removeEventListener('keydown', Sidepannel_PlayerModeKeyGuard, true);
            Sidepannel_PlayerModeKeyGuard = null;
        }
        return;
    }

    if (Sidepannel_PlayerModeKeyGuard) return;

    // The player key handler is registered on the same body, and Android TV remotes
    // can deliver the same key to another legacy owner before the side-panel handler.
    // Capture the D-pad here and dispatch it exactly once to the feed owner.
    Sidepannel_PlayerModeKeyGuard = function (event) {
        if (!Sidepannel_PlayerMode) return;
        switch (event.keyCode) {
            case KEY_KEYBOARD_BACKSPACE:
            case KEY_RETURN:
            case KEY_3:
            case KEY_RIGHT:
            case KEY_LEFT:
            case KEY_PG_UP:
            case KEY_UP:
            case KEY_PG_DOWN:
            case KEY_DOWN:
            case KEY_1:
            case KEY_PLAY:
            case KEY_PLAYPAUSE:
            case KEY_KEYBOARD_SPACE:
            case KEY_ENTER:
                if (event.preventDefault) event.preventDefault();
                if (event.stopImmediatePropagation) event.stopImmediatePropagation();
                Sidepannel_handleKeyDown(event);
                break;
            default:
                break;
        }
    };
    Main_body.addEventListener('keydown', Sidepannel_PlayerModeKeyGuard, true);
}

function Sidepannel_SetPlayerOverlay(show) {
    var getElement = typeof Main_getElementById === 'function' ? Main_getElementById : function () { return null; },
        feed = (typeof Sidepannel_scenefeed !== 'undefined' && Sidepannel_scenefeed) || getElement('scenefeed'),
        scene = (typeof Main_Scene2Doc !== 'undefined' && Main_Scene2Doc) || getElement('scene2');

    if (show) {
        if (!feed || !scene || !feed.parentNode) return false;
        if (!feed.className || feed.className.indexOf('player_feed_compact') < 0) feed.className = (feed.className || '') + ' player_feed_compact';
        if (feed.parentNode === scene) return true;

        // side_panel is already a child of scenefeed. Move the complete feed subtree
        // as one unit so its rail, thumbnail and warning UI keep their original DOM
        // relationships and event ownership while the browsing scene is hidden.
        Sidepannel_PlayerOverlayState = {
            element: feed,
            parent: feed.parentNode,
            nextSibling: feed.nextSibling,
            position: feed.style.position,
            top: feed.style.top,
            left: feed.style.left,
            width: feed.style.width,
            height: feed.style.height,
            transform: feed.style.transform,
            zIndex: feed.style.zIndex,
            pointerEvents: feed.style.pointerEvents,
            opacity: feed.style.opacity,
            background: feed.style.background
        };

        scene.appendChild(feed);
        feed.style.position = 'absolute';
        feed.style.top = '0';
        feed.style.left = '0';
        feed.style.width = '100%';
        feed.style.height = '100%';
        feed.style.transform = 'none';
        feed.style.zIndex = '50';
        feed.style.pointerEvents = 'auto';
        feed.style.opacity = '1';
        feed.style.background = 'transparent';
        return true;
    }

    var state = Sidepannel_PlayerOverlayState;
    if (!state) return false;

    if (state.nextSibling && state.nextSibling.parentNode === state.parent) {
        state.parent.insertBefore(state.element, state.nextSibling);
    } else {
        state.parent.appendChild(state.element);
    }

    state.element.style.position = state.position;
    state.element.style.top = state.top;
    state.element.style.left = state.left;
    state.element.style.width = state.width;
    state.element.style.height = state.height;
    state.element.style.transform = state.transform;
    state.element.style.zIndex = state.zIndex;
    state.element.style.pointerEvents = state.pointerEvents;
    state.element.style.opacity = state.opacity;
    state.element.style.background = state.background;
    state.element.className = state.element.className.replace(/\s*player_feed_compact\b/g, '');

    Sidepannel_PlayerOverlayState = null;
    return true;
}

function Sidepannel_AddFocusMain() {
    Main_AddClass(
        'side_panel_movel_new_' + Sidepannel_Sidepannel_Pos,
        Sidepannel_Sidepannel_Pos < 8 ? 'side_panel_new_icons_text' : 'side_panel_new_icons_text_botton'
    );
}

function Sidepannel_RemoveFocusMain() {
    Main_RemoveClass(
        'side_panel_movel_new_' + Sidepannel_Sidepannel_Pos,
        Sidepannel_Sidepannel_Pos < 8 ? 'side_panel_new_icons_text' : 'side_panel_new_icons_text_botton'
    );
}

function Sidepannel_AddFocusLiveFeed(skipAnimation) {
    var size = Sidepannel_GetSize();

    if (size) {
        Main_AddClass(UserLiveFeed_side_ids[0] + Sidepannel_PosFeed, 'side_panel_div_focused');
        Sidepannel_Scroll(skipAnimation);
        Sidepannel_UpdateThumb();
        Main_values.UserSidePannel_LastPositionId = UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][Sidepannel_PosFeed][14];

        var pos = Sidepannel_PosFeed + 1;

        if (pos < 10) pos = STR_SPACE_HTML + STR_SPACE_HTML + STR_SPACE_HTML + STR_SPACE_HTML + pos;
        else if (pos < 100) pos = STR_SPACE_HTML + STR_SPACE_HTML + pos;

        Main_innerHTMLWithEle(Sidepannel_PosCounter, pos + '/' + size);
    } else {
        if (!UserLiveFeed_loadingData[UserLiveFeedobj_UserLivePos]) {
            Main_getElementById('side_panel_warn').style.display = 'inline-block';
        }

        Main_AddClassWithEle(Sidepannel_ThumbDoc, 'opacity_zero');

        if (Sidepannel_isShowingUserLive()) {
            Sidepannel_CheckIfIsLiveSTop();
        }

        Main_textContentWithEle(Sidepannel_PosCounter, '');
    }

    Main_SaveValuesWithTimeout();
}

function Sidepannel_RemoveFocusFeed(PreventCleanQualities, PreservePlayer) {
    Sidepannel_CheckIfIsLiveSTop(PreventCleanQualities || PreservePlayer);

    if (Sidepannel_ObjNotNull() && !UserLiveFeed_loadingData[UserLiveFeedobj_UserLivePos]) {
        Main_RemoveClass(UserLiveFeed_side_ids[0] + Sidepannel_PosFeed, 'side_panel_div_focused');
    }
}

function Sidepannel_FindClosest() {
    if (UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][Main_values.UserSidePannel_LastPosition]) {
        Sidepannel_PosFeed = Main_values.UserSidePannel_LastPosition;
    } else if (Sidepannel_GetSize()) {
        var i = Main_values.UserSidePannel_LastPosition;

        for (i; i >= 0; i--) {
            if (UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][i]) {
                Sidepannel_PosFeed = i;
                break;
            }
        }
    }
}

function Sidepannel_isShowingUserLive() {
    return (
        Sidepannel_isShowingUserLiveSide() &&
        (Main_isScene1DocVisible() || (Sidepannel_PlayerMode && Sidepannel_PlayerOverlayState && Main_isScene2DocVisible()))
    );
}

function Sidepannel_isShowingUserLiveSide() {
    return (
        !Main_A_includes_B(Sidepannel_SidepannelDoc.className, 'side_panel_hide') &&
        !Main_A_includes_B(Sidepannel_SidepannelDoc.className, 'side_panel_hide_full')
    );
}

function Sidepannel_GetObj() {
    return Sidepannel_GetObjPos(Sidepannel_PosFeed);
}

function Sidepannel_GetObjPos(pos) {
    return Main_Slice(UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][pos]);
}

function Sidepannel_ObjNotNull() {
    return Sidepannel_ObjNotNullPos(Sidepannel_PosFeed);
}

function Sidepannel_ObjNotNullPos(Pos) {
    return Boolean(UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][Pos] && !UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][0].image);
}

var Sidepannel_UpdateThumbDivName;
var Sidepannel_UpdateThumbDivQuality;
var Sidepannel_UpdateThumbDivTitle;
var Sidepannel_UpdateThumbDivGame;
var Sidepannel_UpdateThumbDivViews;
var Sidepannel_UpdateThumbDivSince;
var Sidepannel_UpdateThumbDivThumb;

function Sidepannel_UpdateThumbDiv() {
    if (Sidepannel_ObjNotNull()) {
        var info = Sidepannel_GetObj();

        Sidepannel_UpdateThumbDoc.onerror = function () {
            this.onerror = null;
            this.src = IMG_404_VIDEO;
        };
        Sidepannel_UpdateThumbDoc.src = info[0].replace('{width}x{height}', Main_SidePannelSize) + Main_randomImg;

        Main_innerHTMLWithEle(Sidepannel_UpdateThumbDivName, Sidepannel_partnerIcon(Main_ReplaceLargeFont(info[1]), info[10], info[8]));
        Main_innerHTMLWithEle(Sidepannel_UpdateThumbDivQuality, info[5]);
        Main_innerHTMLWithEle(Sidepannel_UpdateThumbDivTitle, Main_ReplaceLargeFont(twemoji.parse(info[2])));
        Main_innerHTMLWithEle(Sidepannel_UpdateThumbDivGame, info[3] !== '' ? STR_PLAYING + info[3] : '');
        Main_innerHTMLWithEle(Sidepannel_UpdateThumbDivViews, STR_FOR + info[4] + STR_SPACE_HTML + Main_GetViewerStrings(info[13]));
        Play_LoadLogo(Sidepannel_UpdateThumbDivThumb, info[9]);
        Sidepannel_UpdateSince();
        Sidepannel_updateThumbInfo(info);
    }
}

var Sidepannel_UpdateSinceId;
function Sidepannel_UpdateSince() {
    if (!Sidepannel_isShowingUserLive() || Main_isStopped) return;

    if (Sidepannel_ObjNotNull() && !UserLiveFeed_loadingData[UserLiveFeedobj_UserLivePos]) {
        var info = Sidepannel_GetObj();

        Main_innerHTMLWithEle(Sidepannel_UpdateThumbDivSince, STR_SINCE + Play_streamLiveAtWitDate(new Date().getTime(), info[12]));
    }

    Sidepannel_UpdateSinceId = Main_setTimeout(Sidepannel_UpdateSince, 1000, Sidepannel_UpdateSinceId);
}

function Sidepannel_updateThumbInfo(obj) {
    ScreensObj_getStreamInfo(obj[14], Sidepannel_PosFeed, null, null, null, null, null, Sidepannel_ThumbInfoUpdate, noop_fun);
}

function Sidepannel_ThumbInfoUpdate(obj, checkResult) {
    if (!obj.data.length) {
        return;
    }

    var tempData = ScreensObj_LiveCellArray(obj.data[0]);

    var pos = parseInt(checkResult);

    if (!Sidepannel_ObjNotNullPos(pos)) {
        return;
    }

    var data = Sidepannel_GetObjPos(pos);

    if (data[3] !== tempData[3]) {
        Main_innerHTML(UserLiveFeed_side_ids[8] + pos, tempData[3] !== '' ? tempData[3] : '');
    }

    if (data[13] !== tempData[13]) {
        Main_innerHTML(UserLiveFeed_side_ids[12] + pos, tempData[4]);
    }

    if (pos !== Sidepannel_PosFeed) {
        return;
    }

    if (data[13] !== tempData[13]) {
        Main_innerHTMLWithEle(Sidepannel_UpdateThumbDivViews, STR_FOR + tempData[4] + STR_SPACE_HTML + Main_GetViewerStrings(tempData[13]));
    }
    if (data[2] !== tempData[2]) {
        Main_innerHTMLWithEle(Sidepannel_UpdateThumbDivTitle, Main_ReplaceLargeFont(twemoji.parse(tempData[2])));
    }
    if (data[3] !== tempData[3]) {
        Main_innerHTMLWithEle(Sidepannel_UpdateThumbDivGame, tempData[3] !== '' ? STR_PLAYING + tempData[3] : '');
    }
}

function Sidepannel_UpdateThumb() {
    Sidepannel_PreviewSelectionGeneration++;
    if (Sidepannel_PlayerMode) {
        Main_RemoveClassWithEle(Sidepannel_ThumbDoc, 'opacity_zero');
        Sidepannel_UpdateThumbDiv();

        // The current main player is already in the preview rectangle. Only
        // request a stream when focus moves to a different channel; after the
        // first rendered frame Android promotes the prepared decoder to player 0.
        if (!Main_isStopped && Settings_Obj_default('show_side_player') && Sidepannel_ObjNotNull()) {
            var selectedId = UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][Sidepannel_PosFeed][14];
            if (Sidepannel_ActivePreviewId && Main_A_equals_B(selectedId, Sidepannel_ActivePreviewId)) {
                Main_clearTimeout(Sidepannel_CheckIfIsLiveStartId);
                Sidepannel_CheckIfIsLiveStartId = null;
            } else {
                Sidepannel_CheckIfIsLiveStart();
            }
        }
        return;
    }

    Sidepannel_UpdateThumbDiv();

    if (Sidepannel_isShowingUserLive()) {
        Main_RemoveClassWithEle(Sidepannel_ThumbDoc, 'opacity_zero');

        if (!Main_isStopped && Settings_Obj_default('show_side_player')) {
            if (Sidepannel_ObjNotNull()) {
                var ChannelId = UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][Sidepannel_PosFeed][14];

                if (Play_PreviewId && Main_A_equals_B(ChannelId, Play_PreviewId)) {
                    Main_clearTimeout(Sidepannel_CheckIfIsLiveStartId);
                    Sidepannel_CheckIfIsLiveStartId = null;
                } else if (!Play_PreviewVideoEnded) {
                    Sidepannel_CheckIfIsLiveStart();
                }

                Play_PreviewVideoEnded = false;
            }
        }
    }
}

function Sidepannel_CheckIfIsLiveSTop(PreventCleanQualities) {
    Sidepannel_PreviewSelectionGeneration++;
    Main_clearTimeout(Sidepannel_CheckIfIsLiveStartId);
    Main_clearTimeout(Sidepannel_UpdateSinceId);

    if (Main_IsOn_OSInterface) {
        // Focus movement preserves the promoted main player, but must cancel a
        // not-yet-promoted staging decoder. Otherwise its first-frame callback can
        // replace the video for a card that is no longer selected.
        if (Sidepannel_PlayerMode && Sidepannel_PendingPreview) {
            // The unpromoted candidate lives in PlayerObj[4]. ClearFeedPlayer
            // cancels that staging decoder without touching the promoted main player.
            OSInterface_ClearFeedPlayer();
            Sidepannel_PendingPreview = null;
        }

        if (!PreventCleanQualities) {
            // Outside focus movement, clear the feed preview as usual. In player
            // mode this only clears the staging slot; the promoted decoder lives in
            // player 0 and is restored/committed by Sidepannel_ClosePlayerFeed().
            if (!Sidepannel_PlayerMode || Sidepannel_PreviewPos >= 0) {
                OSInterface_ClearSidePanelPlayer();
            }
            Play_CheckIfIsLiveCleanEnd();
        }
    }
    Sidepannel_HideWarningDialog();
}

var Sidepannel_CheckIfIsLiveStartId;
function Sidepannel_CheckIfIsLiveStart() {
    Sidepannel_CheckIfIsLiveStartId = Main_setTimeout(
        function () {
            Sidepannel_CheckIfIsLive();
        },
        DefaultPreviewDelay + Settings_PreviewDelay[Settings_Obj_default('show_feed_player_delay')],
        Sidepannel_CheckIfIsLiveStartId
    );
}

function Sidepannel_CheckIfIsLive() {
    if (!Main_IsOn_OSInterface) {
        return;
    }

    if (!Main_isStopped && Sidepannel_ObjNotNull() && Sidepannel_isShowingUserLive()) {
        var channel = PlayHLS_Id(UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][Sidepannel_PosFeed]);

        PlayHLS_GetPlayListAsync(
            true,
            channel,
            Sidepannel_PosFeed % 100,
            Sidepannel_PreviewSelectionGeneration,
            Sidepannel_CheckIfIsLiveResult
        );
    }
}

var Sidepannel_PlayerViewSidePanelSet;
function Sidepannel_CheckIfIsLiveResult(StreamData, x, y) {
    if (
        !Main_isStopped &&
        Sidepannel_isShowingUserLive() &&
        x === Sidepannel_PreviewSelectionGeneration &&
        y === Sidepannel_PosFeed % 100 &&
        !Main_isUpdateDialogVisible() &&
        !Main_isChangeDialogVisible()
    ) {
        if (StreamData && Sidepannel_ObjNotNull()) {
            StreamData = JSON.parse(StreamData);

            var StreamInfo = Sidepannel_GetObj();

            if (StreamData.status === 200) {
                Sidepannel_PendingPreview = {
                    url: StreamData.url,
                    responseText: StreamData.responseText,
                    id: StreamInfo[14],
                    position: Sidepannel_PosFeed,
                    generation: Sidepannel_PreviewSelectionGeneration
                };

                if (!Sidepannel_PlayerViewSidePanelSet) {
                    Sidepannel_SetPlayerViewSidePanel();
                }

                // Do not publish this as the selected preview until native playback
                // confirms that the new stream has actually rendered a video frame.
                OSInterface_StartSidePanelPlayer(StreamData.url, StreamData.responseText);

            } else {
                Sidepannel_CheckIfIsLiveWarn(
                    StreamInfo[1] +
                        STR_SPACE_HTML +
                        STR_LIVE +
                        STR_BR +
                        (StreamData.status === 1 || StreamData.status === 403 ? STR_FORBIDDEN : STR_IS_OFFLINE),
                    0
                );
            }
        }
    }
}

function Sidepannel_OnPreviewReady() {
    var pending = Sidepannel_PendingPreview;
    if (
        !pending ||
        pending.generation !== Sidepannel_PreviewSelectionGeneration ||
        pending.position !== Sidepannel_PosFeed
    ) {
        return;
    }

    Play_PreviewURL = pending.url;
    Play_PreviewResponseText = pending.responseText;
    Play_PreviewId = pending.id;
    Sidepannel_ActivePreviewId = pending.id;
    Sidepannel_PreviewPos = pending.position;
    Sidepannel_PendingPreview = null;
    Sidepannel_UpdateThumbDoc.src = IMG_404_BANNER;
}

function Sidepannel_OnPreviewError() {
    Sidepannel_PendingPreview = null;
    Sidepannel_ManualPreviewPending = false;
}

function Sidepannel_SetPlayerViewSidePanel() {
    var Rect = Sidepannel_UpdateThumbDoc.parentElement.getBoundingClientRect();
    OSInterface_SetPlayerViewSidePanel(Rect.bottom, Rect.right, Rect.left, window.innerHeight);
    Sidepannel_PlayerViewSidePanelSet = true;
}

function Sidepannel_CheckIfIsLiveWarn(ErroText, time) {
    OSInterface_ClearSidePanelPlayer();
    Play_CheckIfIsLiveCleanEnd();
    Sidepannel_UpdateThumbDiv();
    Sidepannel_showWarningDialog(ErroText, time);
}

var Sidepannel_showWarningDialogId;
function Sidepannel_showWarningDialog(text, timeout) {
    Main_innerHTML('sidepannel_dialog_warning_text', text);
    Main_ShowElement('sidepannel_dialog_warning');

    if (timeout) {
        Sidepannel_showWarningDialogId = Main_setTimeout(Sidepannel_HideWarningDialog, timeout, Sidepannel_showWarningDialogId);
    }
}

function Sidepannel_HideWarningDialog() {
    //Cancel any pending auto-hide of this dialog, not the history save debounce
    Main_clearTimeout(Sidepannel_showWarningDialogId);
    Main_HideElement('sidepannel_dialog_warning');
}

function Sidepannel_partnerIcon(name, partner, isrerun) {
    return (
        '<div id="feed_thumb_partnericon" class="partnericon_div"> ' +
        name +
        STR_SPACE_HTML +
        STR_SPACE_HTML +
        '</div>' +
        (partner
            ? '<img id="feed_thumb_partnerimg" class="partnericon_img" alt="" src="' + IMG_PARTNER + '">' + STR_SPACE_HTML + STR_SPACE_HTML
            : '') +
        '<div id="feed_thumb_partnertext" class="partnericon_text" style="background: #' +
        (isrerun ? 'FFFFFF; color: #000000;' : 'E21212;') +
        '">' +
        STR_SPACE_HTML +
        STR_SPACE_HTML +
        (isrerun ? STR_RERUN : STR_LIVE) +
        STR_SPACE_HTML +
        STR_SPACE_HTML +
        '</div>'
    );
}

function Sidepannel_PreloadImgs() {
    if (!Sidepannel_isShowingUserLive()) return;

    //Preload each thumbnail only once per feed load, posting the remaining urls
    //on every call re-downloads the whole feed each time the panel opens or a new page lands
    var i = 0,
        len = UserLiveFeed_PreloadImgs.length;

    for (i; i < len; i++) {
        if (!UserLiveFeed_PreloadImgsDone.hasOwnProperty(UserLiveFeed_PreloadImgs[i])) {
            UserLiveFeed_PreloadImgsDone[UserLiveFeed_PreloadImgs[i]] = 1;
            Main_ImageLoaderWorker.postMessage(UserLiveFeed_PreloadImgs[i].replace('{width}x{height}', Main_SidePannelSize) + Main_randomImg);
        }
    }
}

function Sidepannel_GetSize() {
    //All children of the scroll doc are feed entries, childElementCount avoids a class scan on every key press
    return Sidepannel_ScroolDoc.childElementCount;
}

function Sidepannel_KeyEnterUser() {
    if (Sidepannel_Sidepannel_Pos >= 3 && Sidepannel_Sidepannel_Pos <= 6 && !AddUser_UsernameArray[0].access_token) {
        Sidepannel_ShowNoUserWarning();
        return;
    }

    if (Sidepannel_Sidepannel_Pos !== 2 && Sidepannel_Sidepannel_Pos !== 13) Sidepannel_Hide();

    if (Sidepannel_Sidepannel_Pos === 2) {
        Main_values.Sidepannel_IsUser = false;
        Sidepannel_SetDefaultLabels();
        Sidepannel_UnSetTopOpacity();
    } else if (Sidepannel_Sidepannel_Pos === 3) Sidepannel_Go(Main_UserLive);
    else if (Sidepannel_Sidepannel_Pos === 4) Sidepannel_Go(Main_usergames);
    else if (Sidepannel_Sidepannel_Pos === 5) Sidepannel_Go(Main_UserVod);
    else if (Sidepannel_Sidepannel_Pos === 6) Sidepannel_Go(Main_UserChannels);
    else if (Sidepannel_Sidepannel_Pos === 7) {
        //A Kick only user id is kick:<user id>, its channel is kick:<slug>
        Main_values.Main_selectedChannel_id = KickUser_IsKickOnly() ? KickApi_Id(AddUser_UsernameArray[0].kick.slug) : AddUser_UsernameArray[0].id;
        Main_values.Main_selectedChannelDisplayname = AddUser_UsernameArray[0].display_name
            ? AddUser_UsernameArray[0].display_name
            : AddUser_UsernameArray[0].name;
        Main_values.Main_selectedChannel = AddUser_UsernameArray[0].name;

        Main_values.Main_BeforeChannel = Main_values.Main_Go;
        Main_values.Main_Go = Main_ChannelContent;
        Main_values.Main_BeforeChannelisSet = true;
        AddCode_IsFollowing = false;
        ChannelContent_UserChannels = false;
        Main_ExitCurrent(Main_values.Main_BeforeChannel);
        Main_values.My_channel = true;
        Main_SwitchScreen();
    } else if (Sidepannel_Sidepannel_Pos === 8) {
        Sidepannel_Go(Main_History[Main_values.HistoryPos]);
    } else if (Sidepannel_Sidepannel_Pos === 9) {
        Sidepannel_Go(Main_Blocked);
    } else {
        Sidepannel_KeyEnterBase();
    }
}

function Sidepannel_KeyEnterBase() {
    if (!Sidepannel_Sidepannel_Pos) {
        Main_values.Main_Before = Main_values.Main_Go;
        Main_ExitCurrent(Main_values.Main_Go);
        if (AddUser_UserIsSet()) Users_init();
        else AddUser_init();
    } else if (Sidepannel_Sidepannel_Pos === 1) {
        if (Main_values.Main_Go !== Main_Search) {
            if (
                !Main_values.Search_isSearching &&
                (Main_values.Main_Go === Main_ChannelContent || Main_values.Main_Go === Main_ChannelClip || Main_values.Main_Go === Main_ChannelVod)
            ) {
                ChannelContent_SetChannelValue();
            }

            Main_OpenSearch();
        } else {
            Main_addEventListener('keydown', Sidepannel_Callback);
        }
    } else if (Sidepannel_Sidepannel_Pos === 10) {
        Main_showSettings();
    } else if (Sidepannel_Sidepannel_Pos === 11) {
        Main_showAboutDialog(Sidepannel_Callback, ScreenObj[Main_values.Main_Go].key_controls);
    } else if (Sidepannel_Sidepannel_Pos === 12) {
        Main_showControlsDialog(Sidepannel_Callback, ScreenObj[Main_values.Main_Go].key_controls);
    } else if (Sidepannel_Sidepannel_Pos === 13) {
        Main_showExitDialog();
    } else if (Sidepannel_Sidepannel_Pos === 14) {
        Main_UpdateDialogShowCheck();
    }
}

function Sidepannel_KeyEnter() {
    if (Main_values.Sidepannel_IsUser) {
        Sidepannel_KeyEnterUser();
        return;
    }

    if (Sidepannel_Sidepannel_Pos !== 2) {
        Sidepannel_Hide();
    }

    if (Sidepannel_Sidepannel_Pos === 2) {
        if (AddUser_IsUserSet()) {
            Sidepannel_SetUserLabels();
            Sidepannel_UnSetTopOpacity();
        } else {
            Sidepannel_ShowNoUserWarning();
        }
    } else if (Sidepannel_Sidepannel_Pos === 3) Sidepannel_Go(Main_Live);
    else if (Sidepannel_Sidepannel_Pos === 4) Sidepannel_Go(Main_Featured);
    else if (Sidepannel_Sidepannel_Pos === 5) Sidepannel_Go(Main_games);
    else if (Sidepannel_Sidepannel_Pos === 6) Sidepannel_Go(Main_Vod);
    else if (Sidepannel_Sidepannel_Pos === 7) Sidepannel_Go(Main_Clip);
    else Sidepannel_KeyEnterBase();
}

function Sidepannel_Go(GoTo) {
    if (GoTo === Main_values.Main_Go) {
        Main_addEventListener('keydown', Sidepannel_Callback);
        Main_SwitchScreen();
    } else {
        Main_values.Search_isSearching = false;
        Main_values.Main_Before = Main_values.Main_Go;
        Main_values.Main_Go = GoTo;
        Main_ExitCurrent(Main_values.Main_Before);
        Main_SwitchScreen();
    }
}

function Sidepannel_Start(callback, forceFeed) {
    Sidepannel_Callback = callback;
    // The player explicitly opens this feed with forceFeed=true. Do not rely only
    // on function identity here: wrappers and remote-key dispatch can pass an
    // equivalent callback while the live player is already active.
    Sidepannel_PlayerMode = Boolean(
        (forceFeed &&
            typeof Play_isOn !== 'undefined' &&
            Play_isOn &&
            typeof Main_isStopped !== 'undefined' &&
            !Main_isStopped &&
            typeof Main_isScene2DocVisible === 'function' &&
            Main_isScene2DocVisible()) ||
            (typeof Play_handleKeyDown !== 'undefined' && callback === Play_handleKeyDown)
    );
    Main_removeEventListener('keydown', Sidepannel_Callback);
    if (!Sidepannel_IsMain || forceFeed) {
        if (AddUser_UserHasToken() || KickUser_IsKickOnly()) {
            Sidepannel_StartFeed();
        } else {
            Sidepannel_ShowNoUserWarning();
            Sidepannel_StartMain();
        }
    } else Sidepannel_StartMain();
}

function Sidepannel_StartFeed() {
    if (Sidepannel_PlayerMode) {
        // A new panel session invalidates playlist responses from any previous scene.
        Sidepannel_PreviewSelectionGeneration++;
        // Snapshot the original channel. Preview swaps reuse the main PlayerView,
        // so Back must explicitly restore this stream if a different channel rendered.
        Sidepannel_OriginalPlayerData =
            Play_data && Play_data.data && Play_data.data.length ? Play_data.data.slice(0) : null;
        Sidepannel_ActivePreviewId = Sidepannel_OriginalPlayerData ? Sidepannel_OriginalPlayerData[14] : null;
        Sidepannel_PreviewPos = -1;
        Sidepannel_Scroll_Offset = 0;
        Sidepannel_ScroolDoc.style.transition = 'none';
        Sidepannel_ScroolDoc.style.transform = 'translateY(0)';
        Sidepannel_ManualPreviewPending = false;
        Sidepannel_PendingPreview = null;
        Main_clearTimeout(Sidepannel_CheckIfIsLiveStartId);
        Sidepannel_CheckIfIsLiveStartId = null;
        Sidepannel_SetPlayerOverlay(true);
        Sidepannel_SetPlayerModeKeyGuard(true);
        Sidepannel_ChangeFocusAnimationFinished = true;
    }
    Main_HideElement('navigation-shell');
    Main_HideLoadDialog();
    Sidepannel_IsMain = false;
    Main_addEventListener('keydown', Sidepannel_handleKeyDown);

    Main_RemoveClassWithEle(Sidepannel_SidepannelDoc, 'side_panel_hide');
    Main_RemoveClassWithEle(Sidepannel_SidepannelDoc, 'side_panel_hide_full');
    Main_RemoveClassWithEle(Sidepannel_SidepannelInnerDoc, 'side_panel_inner_hide');
    Main_RemoveClassWithEle(Sidepannel_SidepannelRow_0, 'opacity_zero');
    Main_RemoveClassWithEle(Sidepannel_SidepannelLoadingDialog, 'side_panel_dialog_hide');

    Sidepannel_ShowFeed();
    Sidepannel_HideMain(true);

    if (Sidepannel_PlayerMode && Main_IsOn_OSInterface && Play_isOn && !Main_isStopped) {
        // Calculate the small staging rectangle for PlayerObj[4], but keep the
        // already-playing main PlayerView fullscreen. ReUsePlayer(0) will promote
        // the ready decoder into that same fullscreen view. Moving player 0 into
        // the card rectangle is what caused the rest of the screen to go black.
        Sidepannel_SetPlayerViewSidePanel();
    }
}

function Sidepannel_ShowFeed() {
    var ForceRefresh = false;

    Sidepannel_Showscenefeed();

    if (
        UserLiveFeedobj_LiveFeedOldUserName !== AddUser_UsernameArray[0].name ||
        !UserLiveFeed_ObjNotNull(UserLiveFeedobj_UserLivePos) ||
        UserLiveFeed_DataObj[UserLiveFeedobj_UserLivePos][0].image ||
        new Date().getTime() > UserLiveFeed_lastRefresh[UserLiveFeedobj_UserLivePos] + Settings_GetAutoRefreshTimeout() ||
        !Main_A_equals_B(UserLiveFeed_obj[UserLiveFeedobj_UserLivePos].sorting, Settings_value.live_feed_sort.defaultValue) ||
        UserLiveFeed_obj[UserLiveFeedobj_UserLivePos].enable_mature !== Settings_value.enable_mature.defaultValue ||
        !Main_A_equals_B(UserLiveFeed_obj[UserLiveFeedobj_UserLivePos].Lang, Settings_AppLang)
    ) {
        ForceRefresh = true;
    }

    UserLiveFeedobj_LiveFeedOldUserName = AddUser_UsernameArray[0].name;

    if ((ForceRefresh || !UserLiveFeed_status[UserLiveFeedobj_UserLivePos]) && !UserLiveFeed_loadingData[UserLiveFeedobj_UserLivePos]) {
        UserLiveFeed_RefreshLive();
    } else if (Sidepannel_ObjNotNull()) {
        Sidepannel_PreloadImgs();
        Sidepannel_AddFocusLiveFeed(true);
        Sidepannel_SetLastRefresh();
    }

}

function Sidepannel_Showscenefeed() {
    Main_AddClassWithEle(Sidepannel_scenefeed, Screens_SettingDoAnimations ? 'scenefeed_background' : 'scenefeed_background_no_ani');
    Main_RemoveClassWithEle(Sidepannel_scenefeed, 'feed_screen_input');
}

function Sidepannel_Hidecenefeed() {
    Main_RemoveClassWithEle(Sidepannel_scenefeed, Screens_SettingDoAnimations ? 'scenefeed_background' : 'scenefeed_background_no_ani');
    Main_AddClassWithEle(Sidepannel_scenefeed, 'feed_screen_input');
}

function Sidepannel_SetLastRefresh() {
    if (!UserLiveFeed_lastRefresh[UserLiveFeedobj_UserLivePos]) return;

    Sidepannel_SetLastRefreshUpDiv(new Date().getTime() - UserLiveFeed_lastRefresh[UserLiveFeedobj_UserLivePos]);
}

function Sidepannel_SetLastRefreshUpDiv(date) {
    Main_innerHTMLWithEle(Sidepannel_LastRefreshDiv, STR_REFRESH + STR_SPACE_HTML + '(' + STR_LAST_REFRESH + Play_timeDay(date) + ')');
}

function Sidepannel_StartMain() {
    Sidepannel_IsMain = true;
    Sidepannel_Hidecenefeed();
    Navigation_Render(Main_values.Main_Go);
    Navigation_Open(Sidepannel_Callback);
}

function Sidepannel_isShowingMenus() {
    return Navigation_Region === 'rail';
}

function Sidepannel_HideMain(hideAll) {
    var size = AddUser_UsernameArray[0] ? AddUser_UsernameArray[0].display_name.length : STR_USER_ADD;
    size = size > 11 ? size - 11 : 0;

    if (hideAll) Sidepannel_FixDiv.style.marginLeft = '-' + Sidepannel_FixdefaultMargin + '%';

    var pos = hideAll ? Sidepannel_MovelDiv.offsetWidth : Sidepannel_MovelDiv.offsetWidth - Sidepannel_FixDiv.offsetWidth;

    Sidepannel_MovelDiv.style.transform = 'translateX(-' + (pos / BodyfontSize + Sidepannel_OffsetMovelTransform) + 'em)';
}

function Sidepannel_Hide(PreventCleanQualities, PreservePlayer) {
    Navigation_Close(false);
    if (!PreventCleanQualities) {
        Sidepannel_HideMain();
        Sidepannel_RemoveFocusMain();
        Sidepannel_FixDiv.style.marginLeft = '';
        Main_AddClassWithEle(Sidepannel_ThumbDoc, 'opacity_zero');
        Sidepannel_Hidecenefeed();
    }
    Sidepannel_HideEle(PreventCleanQualities, false, PreservePlayer);

    Main_removeEventListener('keydown', Sidepannel_handleKeyDown);
    Main_removeEventListener('keydown', Sidepannel_handleKeyDownMain);
    Sidepannel_SetPlayerModeKeyGuard(false);
    if (Sidepannel_PlayerOverlayState) Sidepannel_SetPlayerOverlay(false);
}

function Sidepannel_HideEle(PreventCleanQualities, full, PreservePlayer) {
    Sidepannel_RemoveFocusFeed(PreventCleanQualities, PreservePlayer);

    if (!PreventCleanQualities) {
        Main_AddClassWithEle(Sidepannel_SidepannelDoc, full ? 'side_panel_hide_full' : 'side_panel_hide');
        Main_AddClassWithEle(Sidepannel_SidepannelInnerDoc, 'side_panel_inner_hide');
        Main_AddClassWithEle(Sidepannel_SidepannelRow_0, 'opacity_zero');
        Main_AddClassWithEle(Sidepannel_SidepannelLoadingDialog, 'side_panel_dialog_hide');
    }
}

function Sidepannel_SetTopOpacity(Main_Go) {
    if (Sidepannel_Pos_Screens[Main_Go]) {
        Sidepannel_Sidepannel_Pos = Sidepannel_Pos_Screens[Main_Go];
    }

    Sidepannel_UnSetTopOpacity();

    if (Sidepannel_Sidepannel_Pos && Sidepannel_Sidepannel_Pos < 10) {
        Main_AddClass('side_panel_new_' + Sidepannel_Sidepannel_Pos, 'side_panel_new_icons_start');
    }
}

var Sidepannel_Pos_Screens = [
    1, //Main_Search 0
    3, //Main_Live 1
    0, //Main_Users 2
    4, //Main_Featured 3
    5, //Main_games 4
    6, //Main_Vod 5
    7, //Main_Clip 6
    3, //Main_UserLive 7
    4, //Main_usergames 8
    5, //Main_UserVod 9
    6, //Main_UserChannels 10
    1, // Main_SearchGames 11
    1, // Main_SearchLive 12
    1, // Main_SearchChannels 13
    0, // Main_ChannelContent 14
    0, // Main_ChannelVod 15
    0, // Main_ChannelClip 16
    0, // Main_addUser 17
    0, //Main_aGame 18
    0, //Main_AGameVod 19
    0, //Main_AGameClip 20
    8, //Main_AGameClip 21
    8, //Main_AGameClip 22
    8, //Main_AGameClip 23
    3, //Main_AGameClip 24
    9, //Main_AGameClip 25
    1 // Main_SearchVod 26
];

function Sidepannel_UnSetTopOpacity() {
    for (var i = 1; i < 10; i++) Main_RemoveClass('side_panel_new_' + i, 'side_panel_new_icons_start');
}

function Sidepannel_SetUserLabels() {
    Main_values.Sidepannel_IsUser = true;

    Main_innerHTML('side_panel_movel_user_text', STR_SPACE_HTML + STR_USER_MENU + STR_SPACE_HTML);
    Main_ShowElement('side_panel_movel_user_text_holder');
    Main_ShowElement('side_panel_movel_new_8');
    Main_ShowElement('side_panel_new_8');
    Main_ShowElement('side_panel_movel_new_9');
    Main_ShowElement('side_panel_new_9');

    Main_ShowElement('side_panel_movel_new_6');
    Main_ShowElement('side_panel_new_6');
    Main_ShowElement('side_panel_movel_new_7');
    Main_ShowElement('side_panel_new_7');

    Main_innerHTML('side_panel_movel_new_2', STR_MAIN_MENU);
    Main_innerHTML('side_panel_movel_new_4', STR_GAMES);
    Main_innerHTML('side_panel_movel_new_5', STR_VIDEOS);
    Main_innerHTML('side_panel_movel_new_6', STR_CHANNELS);
    Main_innerHTML('side_panel_movel_new_7', STR_USER_MY_CHANNEL);
    Main_innerHTML('side_panel_movel_new_8', STR_HISTORY);
    Main_innerHTML('side_panel_movel_new_9', STR_BLOCKED);

    Sidepannel_SetIcons('side_panel_new_2', 'arrow-left', 'font-size: 115%; position: relative; top: 2%;');
    Sidepannel_SetIcons('side_panel_new_4', 'gamepad', 'font-size: 115%;');
    Sidepannel_SetIcons('side_panel_new_5', 'movie-play');
    Sidepannel_SetIcons('side_panel_new_6', 'filmstrip');
    Sidepannel_SetIcons('side_panel_new_7', 'user', 'font-size: 115%; position: relative; top: 2%;');
}

function Sidepannel_SetDefaultLabels() {
    if (AddUser_UsernameArray[0]) Sidepannel_SetUserLabel(AddUser_UsernameArray[0].display_name);
    else Sidepannel_SetUserLabel(STR_USER_ADD);

    Main_HideElement('side_panel_movel_new_8');
    Main_HideElement('side_panel_new_8');
    Main_HideElement('side_panel_movel_new_9');
    Main_HideElement('side_panel_new_9');
    Main_ShowElement('side_panel_movel_new_5');
    Main_ShowElement('side_panel_new_5');

    Main_HideElement('side_panel_movel_user_text_holder');

    Main_innerHTML('side_panel_movel_new_1', STR_SEARCH);

    Main_innerHTML('side_panel_movel_new_2', STR_USER_MENU);
    Main_innerHTML('side_panel_movel_new_3', STR_LIVE);
    Main_innerHTML('side_panel_movel_new_4', STR_FEATURED);
    Main_innerHTML('side_panel_movel_new_5', STR_GAMES);
    Main_innerHTML('side_panel_movel_new_6', STR_VIDEOS);
    Main_innerHTML('side_panel_movel_new_7', STR_CLIPS);

    Main_innerHTML('side_panel_movel_new_10', STR_SPACE_HTML + STR_SETTINGS);
    Main_innerHTML('side_panel_movel_new_11', STR_SPACE_HTML + STR_ABOUT);
    Main_innerHTML('side_panel_movel_new_12', STR_SPACE_HTML + STR_CONTROLS);
    Main_innerHTML('side_panel_movel_new_13', STR_SPACE_HTML + STR_EXIT);
    Main_innerHTML('side_panel_movel_new_14', STR_SPACE_HTML + STR_UPDATE_CHANGELOG);

    Sidepannel_SetIcons('side_panel_new_1', 'search');
    Sidepannel_SetIcons('side_panel_new_2', 'user', 'font-size: 115%; position: relative; top: 2%;');
    Sidepannel_SetIcons('side_panel_new_4', 'star', 'font-size: 115%; position: relative; top: 2%;');
    Sidepannel_SetIcons('side_panel_new_5', 'gamepad', 'font-size: 115%;');
    Sidepannel_SetIcons('side_panel_new_6', 'movie-play');
    Sidepannel_SetIcons('side_panel_new_7', 'movie');
}

function Sidepannel_SetUserLabel(text) {
    Main_innerHTML(
        'side_panel_movel_new_0',
        text + STR_BR + '<div style="font-size: 45%;display: inline-block; transform: translateY(-80%);">' + STR_USER_EXTRAS + '</div>'
    );
}

function Sidepannel_SetIcons(div, icon, extra_style) {
    if (icon)
        Main_innerHTML(
            div,
            '<i id="icon_' +
                div +
                '" class="icon icon-' +
                icon +
                ' side_panel_new_icons_pad" ' +
                (extra_style ? ' style="' + extra_style + '"' : '') +
                '></i>'
        );
    else Main_textContent(div, '');
}

var Sidepannel_Scroll_Offset = 0;

function Sidepannel_GetVisibleFeedSize() {
    if (!Sidepannel_ScroolDoc || !Sidepannel_ScroolDoc.parentElement) return 0;

    var viewport = Sidepannel_ScroolDoc.parentElement.getBoundingClientRect(),
        children = Sidepannel_ScroolDoc.children,
        visible = 0;

    for (var i = 0; i < children.length; i++) {
        var rect = children[i].getBoundingClientRect();
        if (rect.height > 0 && rect.bottom > viewport.top + 1 && rect.top < viewport.bottom - 1) visible++;
    }

    return visible;
}

function Sidepannel_Scroll() {
    if (!Sidepannel_ScroolDoc || !Sidepannel_ScroolDoc.parentElement) return;

    var children = Sidepannel_ScroolDoc.children,
        selected = children[Sidepannel_PosFeed],
        viewportElement = Sidepannel_ScroolDoc.parentElement,
        viewport = viewportElement.getBoundingClientRect();

    if (!selected || !children.length || viewport.height <= 0) return;

    var rect = selected.getBoundingClientRect(),
        delta = 0,
        contentBottom = 0,
        contentHeight,
        viewportHeight = viewportElement.clientHeight || viewport.height;

    // scrollHeight can report only the clipped height for this absolutely-positioned,
    // overflow-hidden TV feed. Measure the actual row extent instead.
    for (var i = 0; i < children.length; i++) {
        var child = children[i],
            bottom = child.offsetTop + child.offsetHeight;
        if (bottom > contentBottom) contentBottom = bottom;
    }

    contentHeight = Math.max(Sidepannel_ScroolDoc.scrollHeight || 0, contentBottom);
    var maxOffset = Math.max(0, contentHeight - viewportHeight);

    if (rect.top < viewport.top) delta = rect.top - viewport.top;
    else if (rect.bottom > viewport.bottom) delta = rect.bottom - viewport.bottom;

    Sidepannel_Scroll_Offset = Math.max(0, Math.min(maxOffset, Sidepannel_Scroll_Offset + delta));
    Sidepannel_ScroolDoc.style.transition = 'transform 180ms cubic-bezier(0.2, 0, 0.2, 1)';
    Sidepannel_ScroolDoc.style.transform = 'translateY(-' + Sidepannel_Scroll_Offset + 'px)';
}

function Sidepannel_ClosePlayerFeed(openSelected) {
    // Invalidate playlist callbacks before the panel is detached.
    Sidepannel_PreviewSelectionGeneration++;
    var selectedPosition = Sidepannel_PosFeed,
        selectedStream = Sidepannel_ObjNotNullPos(selectedPosition) ? Sidepannel_GetObjPos(selectedPosition) : null,
        selectedId = selectedStream ? selectedStream[14] : null,
        originalStream = Sidepannel_OriginalPlayerData ? Sidepannel_OriginalPlayerData.slice(0) : null,
        originalId = originalStream ? originalStream[14] : null,
        activePreviewId = Sidepannel_ActivePreviewId,
        previewChanged = Boolean(activePreviewId && originalId && !Main_A_equals_B(activePreviewId, originalId)),
        shouldOpenSelected = Boolean(openSelected && selectedStream && selectedId &&
            !Main_A_equals_B(selectedId, activePreviewId)),
        shouldRestoreOriginal = Boolean(!openSelected && previewChanged && originalStream);

    Main_clearTimeout(Sidepannel_PreviewMoveTimeoutId);
    Main_clearTimeout(Sidepannel_CheckIfIsLiveStartId);
    Sidepannel_CheckIfIsLiveStartId = null;
    Sidepannel_PendingPreview = null;
    Sidepannel_ManualPreviewPending = false;
    Sidepannel_PreviewPos = -1;
    Sidepannel_AnimatePromotion = false;

    // The main PlayerView stays fullscreen for the entire browsing session.
    // Cancel only an unpromoted staging decoder; never resize or clear player 0.
    if (Main_IsOn_OSInterface && Sidepannel_PendingPreview) {
        OSInterface_ClearFeedPlayer();
        Sidepannel_PendingPreview = null;
    }

    Sidepannel_Hide(false, true);
    Sidepannel_PlayerMode = false;
    Sidepannel_OriginalPlayerData = null;
    Sidepannel_ActivePreviewId = null;
    Main_addEventListener('keydown', Play_handleKeyDown);
    Play_CheckIfIsLiveCleanEnd();

    if (shouldOpenSelected) {
        Main_OpenLiveStream(selectedStream, selectedPosition, UserLiveFeed_side_ids, Play_handleKeyDown, false, true);
    } else if (shouldRestoreOriginal) {
        Main_OpenLiveStream(originalStream, 0, UserLiveFeed_side_ids, Play_handleKeyDown, false, true);
    }
}

function Sidepannel_userLiveKeyRight() {
    if (Sidepannel_PlayerMode) {
        Sidepannel_ClosePlayerFeed(false);
        return;
    }
    Sidepannel_HideEle(false, true);
    Sidepannel_Hidecenefeed();
    Main_AddClassWithEle(Sidepannel_ThumbDoc, 'opacity_zero');
    Main_removeEventListener('keydown', Sidepannel_handleKeyDown);
    Sidepannel_StartMain();
}

function Sidepannel_userLiveKeyEnter() {
    if (Sidepannel_PlayerMode) {
        if (!UserLiveFeed_loadingData[UserLiveFeedobj_UserLivePos] && Sidepannel_ObjNotNull()) {
            // OK is the only action that may change the stream while browsing.
            Sidepannel_ClosePlayerFeed(true);
        }
        return;
    }

    if (!UserLiveFeed_loadingData[UserLiveFeedobj_UserLivePos] && Sidepannel_ObjNotNull()) {
        var playerMode = Sidepannel_PlayerMode;
        // Let preview cleanup see PlayerMode before it is cleared.
        Sidepannel_Hide(!playerMode);
        Sidepannel_PlayerMode = false;
        Main_values.Play_isHost = false;

        Main_OpenLiveStream(
            Sidepannel_GetObj(),
            Sidepannel_PosFeed,
            UserLiveFeed_side_ids,
            playerMode ? Play_handleKeyDown : Sidepannel_handleKeyDown,
            false
        );
    }
}

//followed controls
function Sidepannel_handleKeyDown(event) {
    switch (event.keyCode) {
        case KEY_KEYBOARD_BACKSPACE:
        case KEY_RETURN:
        case KEY_3:
            if (Sidepannel_PlayerMode) {
                Sidepannel_ClosePlayerFeed(false);
            } else {
                Sidepannel_Hide();
                Main_SwitchScreen();
            }
            break;
        case KEY_RIGHT:
            if (Sidepannel_PlayerMode) {
                Sidepannel_ClosePlayerFeed(false);
            } else {
                Sidepannel_userLiveKeyRight();
            }
            break;
        case KEY_2:
        case KEY_LEFT:
            if (!UserLiveFeed_loadingData[UserLiveFeedobj_UserLivePos]) UserLiveFeed_RefreshLive();
            break;
        case KEY_PG_UP:
        case KEY_UP:
            if (Sidepannel_ChangeFocusAnimationFinished && Sidepannel_GetVisibleFeedSize() > 0 && !UserLiveFeed_loadingData[UserLiveFeedobj_UserLivePos]) {
                Sidepannel_RemoveFocusFeed(false, Sidepannel_PlayerMode);
                Sidepannel_PosFeed = Math.max(0, Sidepannel_PosFeed - 1);
                Sidepannel_AddFocusLiveFeed();
            }
            break;
        case KEY_PG_DOWN:
        case KEY_DOWN:
            if (Sidepannel_ChangeFocusAnimationFinished && Sidepannel_GetVisibleFeedSize() > 0 && !UserLiveFeed_loadingData[UserLiveFeedobj_UserLivePos]) {
                Sidepannel_RemoveFocusFeed(false, Sidepannel_PlayerMode);
                Sidepannel_PosFeed = Math.min(Sidepannel_GetSize() - 1, Sidepannel_PosFeed + 1);
                Sidepannel_AddFocusLiveFeed();
            }
            break;
        case KEY_1:
        case KEY_PLAY:
        case KEY_PLAYPAUSE:
        case KEY_KEYBOARD_SPACE:
        case KEY_ENTER:
            Sidepannel_userLiveKeyEnter();
            break;
        case KEY_PAUSE: //key s
        case KEY_6:
            Main_showSettings();
            Sidepannel_Hide();
            break;
        case KEY_A:
        case KEY_7:
            Main_showAboutDialog(Sidepannel_Callback, ScreenObj[Main_values.Main_Go].key_controls);
            Sidepannel_Hide();
            break;
        case KEY_C:
        case KEY_8:
            Main_showControlsDialog(Sidepannel_Callback, ScreenObj[Main_values.Main_Go].key_controls);
            Sidepannel_Hide();
            break;
        case KEY_E:
        case KEY_9:
            Main_showExitDialog();
            Sidepannel_Hide();
            break;
        case KEY_0:
        case KEY_U:
            Main_UpdateDialogShowCheck();
            break;
        default:
            break;
    }
}

function Sidepannel_MainKeyLeft() {
    if (AddUser_UserHasToken() || KickUser_IsKickOnly()) {
        Main_removeEventListener('keydown', Sidepannel_handleKeyDownMain);
        Sidepannel_StartFeed();
    } else {
        Sidepannel_ShowNoUserWarning();
    }
}

function Sidepannel_ShowNoUserWarning() {
    Main_showWarningDialog(STR_NOKUSER_WARNING, 5000);
}

function Sidepannel_handleMainKey(Down) {
    if (!Main_values.Sidepannel_IsUser && Sidepannel_Sidepannel_Pos === 9) {
        //click down to settings on none user menu
        Sidepannel_Sidepannel_Pos += Down ? 1 : -1;
    }
}

//menu controls
function Sidepannel_handleKeyDownMain(event) {
    switch (event.keyCode) {
        case KEY_KEYBOARD_BACKSPACE:
        case KEY_RETURN:
        case KEY_RIGHT:
            Sidepannel_Hide();
            Main_SwitchScreen();
            break;
        case KEY_3:
        case KEY_LEFT:
            // Opening the feed changes the active key owner during this keydown.
            // Stop this same LEFT event here: the player handler was already registered
            // before the feed guard, so it could otherwise receive the opening key too.
            if (event.preventDefault) event.preventDefault();
            if (event.stopImmediatePropagation) event.stopImmediatePropagation();
            Sidepannel_MainKeyLeft();
            break;
        case KEY_PG_UP:
        case KEY_UP:
            if (Sidepannel_Sidepannel_Pos) {
                Sidepannel_RemoveFocusMain();
                Sidepannel_Sidepannel_Pos--;
                if (!Main_values.Sidepannel_IsUser && Sidepannel_Sidepannel_Pos === 9) {
                    Sidepannel_Sidepannel_Pos -= 2;
                }

                Sidepannel_handleMainKey(false);
                Sidepannel_AddFocusMain();
            }
            break;
        case KEY_PG_DOWN:
        case KEY_DOWN:
            if (Sidepannel_Sidepannel_Pos < 14) {
                Sidepannel_RemoveFocusMain();
                Sidepannel_Sidepannel_Pos++;
                if (!Main_values.Sidepannel_IsUser && Sidepannel_Sidepannel_Pos === 8) {
                    Sidepannel_Sidepannel_Pos++;
                }
                Sidepannel_handleMainKey(true);
                Sidepannel_AddFocusMain();
            }
            break;
        case KEY_1:
        case KEY_PLAY:
        case KEY_PLAYPAUSE:
        case KEY_KEYBOARD_SPACE:
        case KEY_ENTER:
            Sidepannel_KeyEnter();
            break;
        case KEY_PAUSE: //key s
        case KEY_6:
            Main_showSettings();
            Sidepannel_Hide();
            break;
        case KEY_A:
        case KEY_7:
            Main_showAboutDialog(Sidepannel_Callback, ScreenObj[Main_values.Main_Go].key_controls);
            Sidepannel_Hide();
            break;
        case KEY_C:
        case KEY_8:
            Main_showControlsDialog(Sidepannel_Callback, ScreenObj[Main_values.Main_Go].key_controls);
            Sidepannel_Hide();
            break;
        case KEY_E:
        case KEY_9:
            Main_showExitDialog();
            Sidepannel_Hide();
            break;
        default:
            break;
    }
}

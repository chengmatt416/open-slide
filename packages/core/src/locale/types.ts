import type { AgentEffort, AgentPermissionMode } from '../agent/types.ts';
import type { AnimationDirection, AnimationEffect } from '../app/lib/animation/spec.ts';

export type Plural = { one: string; other: string };

export type Locale = {
  id: 'en' | 'zh-TW' | 'zh-CN' | 'ja' | 'es';

  common: {
    cancel: string;
    save: string;
    saving: string;
    saved: string;
    discard: string;
    delete: string;
    rename: string;
    move: string;
    close: string;
    loading: string;
    loadFailed: string;
    home: string;
    add: string;
    done: string;
    tryAgain: string;
    undo: string;
    redo: string;
    selected: string;
  };

  notFound: {
    eyebrow: string;
    title: string;
  };

  slideError: {
    compileTitle: string;
    moduleTitle: string;
    notFoundTitle: string;
    /** {n} = page number */
    renderTitle: string;
    pageCrashed: string;
    staleNotice: string;
    fixHint: string;
    details: string;
    copyPrompt: string;
    copied: string;
    copyFailed: string;
  };

  home: {
    appTitle: string;
    draft: string;
    duplicate: string;
    themes: string;
    assets: string;
    folders: string;
    slides: string;
    menu: string;
    newFolder: string;
    folderName: string;
    restartServer: string;
    restartingServer: string;
    restartServerFailed: string;
    changeIcon: string;
    iconEmojiTab: string;
    iconColorTab: string;
    folderActions: string;
    searchPlaceholder: string;
    clearSearch: string;
    sortLabel: string;
    sortByCreatedDesc: string;
    sortByCreatedAsc: string;
    sortByTitleAsc: string;
    sortByTitleDesc: string;
    noMatches: string;
    nothingMatchesPrefix: string;
    nothingMatchesSuffix: string;
    noSlidesYet: string;
    createSlideHintPrefix: string;
    createSlideHintSuffix: string;
    folderEmptyTitle: string;
    folderEmptyHint: string;
    slideActions: string;
    moveToFolder: string;
    renameDialogEyebrow: string;
    renameDialogTitle: string;
    renameDialogDescription: string;
    slideNamePlaceholder: string;
    moveDialogEyebrow: string;
    moveDialogTitle: string;
    moveDialogDescriptionPrefix: string;
    moveDialogDescriptionSuffix: string;
    deleteDialogEyebrow: string;
    deleteDialogTitle: string;
    deleteDialogDescriptionPrefix: string;
    deleteDialogDescriptionMid: string;
    deleteDialogDescriptionSuffix: string;
    /** template: "Created folder “{name}”" */
    toastFolderCreated: string;
    toastFolderCreateFailed: string;
    /** template: "Duplicated “{slide}” as {newSlide}" */
    toastSlideDuplicated: string;
    toastSlideDuplicateFailed: string;
    /** template: "Moved “{slide}” to {folder}" */
    toastSlideMoved: string;
    toastSlideMoveFailed: string;
    /** template: "Deleted folder “{name}”" */
    toastFolderDeleted: string;
    toastFolderDeleteFailed: string;
    toastFolderReorderFailed: string;
    pickIcon: string;
  };

  slide: {
    resizeSidePanel: string;
    home: string;
    backToHome: string;
    download: string;
    copyLink: string;
    moreActions: string;
    toastCopyLinkSuccess: string;
    toastCopyLinkFailed: string;
    share: string;
    copyEmbedLink: string;
    copyEmbedCode: string;
    toastCopyEmbedLinkSuccess: string;
    toastCopyEmbedCodeSuccess: string;
    exportAsHtml: string;
    exportAsPdf: string;
    exportAsImagePptx: string;
    exportAsPptx: string;
    pdfExportFailed: string;
    pptxExportFailed: string;
    imagePptxExportFailed: string;
    pdfExportSafariUnsupported: string;
    present: string;
    presentMenuAria: string;
    presentInWindow: string;
    presentFullscreen: string;
    presentPresenter: string;
    slidesTab: string;
    assetsTab: string;
    renameSlide: string;
    loadingEyebrow: string;
    loadingAssetsEyebrow: string;
    emptyEyebrow: string;
    nothingToShow: string;
    emptyHintMust: string;
    emptyHintSuffix: string;
  };

  presenter: {
    eyebrow: string;
    notLinked: string;
    nowShowing: string;
    upNext: string;
    lastSlide: string;
    endOfDeck: string;
    speakerNotes: string;
    notesTextSmaller: string;
    notesTextLarger: string;
    noNotesPrefix: string;
    noNotesSuffix: string;
    blackScreen: string;
    whiteScreen: string;
    prev: string;
    next: string;
    black: string;
    white: string;
    reset: string;
    resetTimer: string;
    pause: string;
    resume: string;
    currentTime: string;
    elapsed: string;
    slideTime: string;
    /** template: "Over budget by {time}" */
    overBudget: string;
    /** template: "Ahead by {time}" */
    ahead: string;
    /** template: "Behind by {time}" */
    behind: string;
    onSchedule: string;
    jump: string;
    /** template: "Loading {slideId}…" */
    loadingSlide: string;
    loadingAssets: string;
    switchDeck: string;
    searchDecks: string;
    noDecksFound: string;
  };

  present: {
    prevSlideAria: string;
    nextSlideAria: string;
    overviewAria: string;
    blackoutAria: string;
    whiteoutAria: string;
    laserAria: string;
    presenterAria: string;
    enterFullscreenAria: string;
    exitFullscreenAria: string;
    openInNewTabAria: string;
    helpAria: string;
    exitAria: string;
    elapsedTime: string;
    lastSlideHint: string;
    helpEyebrow: string;
    helpTitle: string;
    shortcutNext: string;
    shortcutPrev: string;
    shortcutFirstLast: string;
    shortcutJump: string;
    shortcutOverview: string;
    shortcutBlack: string;
    shortcutWhite: string;
    shortcutLaser: string;
    shortcutPresenter: string;
    shortcutToggleHelp: string;
    shortcutCloseExit: string;
    overviewDialogAria: string;
    overviewEyebrow: string;
    /** template: "Go to slide {n}" */
    overviewGoToAria: string;
    nowBadge: string;
  };

  inspector: {
    format: string;
    editMode: string;
    previewMode: string;
    closeFormatPanel: string;
    editText: string;
    emptySelectionHint: string;
    textSelectionHint: string;
    elementText: string;
    elementImage: string;
    elementShape: string;
    sourceSection: string;
    rotateHandle: string;
    resizeHandle: string;
    layoutSection: string;
    constrainProportions: string;
    fillSection: string;
    addProperty: string;
    removeProperty: string;
    pageLabel: string;
    pageBackground: string;
    pageBackgroundTheme: string;
    pageBackgroundShared: string;
    pageBackgroundComplex: string;
    pageTransition: string;
    pageTransitionInherited: string;
    pageSteps: string;
    pageStepsCount: Plural;
    pageNone: string;
    transitionKinds: Record<'fade' | 'slide' | 'zoom' | 'wipe' | 'morph' | 'custom', string>;
    animationSection: string;
    animationPreview: string;
    animationAdd: string;
    animationRemove: string;
    animationEarlier: string;
    animationLater: string;
    animationEffect: string;
    animationStart: string;
    animationDirection: string;
    animationDuration: string;
    animationDelay: string;
    animationRepeat: string;
    animationScale: string;
    animationX: string;
    animationY: string;
    animationInCode: string;
    animationOnOpen: string;
    animationClick: string;
    pageAnimations: string;
    pageAnimationsHint: string;
    animationKinds: Record<'entrance' | 'emphasis' | 'exit' | 'motion', string>;
    animationTriggers: Record<'click' | 'with' | 'after', string>;
    animationDirections: Record<AnimationDirection, string>;
    animationEffects: Record<AnimationEffect, string>;
    selectionCount: string;
    positionLabel: string;
    positionX: string;
    positionY: string;
    widthLabel: string;
    heightLabel: string;
    rotationLabel: string;
    alignToLabel: string;
    alignToSelection: string;
    alignToSlide: string;
    alignLeft: string;
    alignCenter: string;
    alignRight: string;
    alignTop: string;
    alignMiddle: string;
    alignBottom: string;
    distributeLabel: string;
    distributeHorizontal: string;
    distributeVertical: string;
    layerLabel: string;
    bringToFront: string;
    bringForward: string;
    sendBackward: string;
    sendToBack: string;
    smartGuides: string;
    selectParent: string;
    restoreBlocked: string;
    copyFailed: string;
    newTextPlaceholder: string;
    imageUploadFailed: string;
    insertLabel: string;
    insertText: string;
    insertShape: string;
    insertImage: string;
    shapeRectangle: string;
    shapeRounded: string;
    shapeEllipse: string;
    shapeLine: string;
    cut: string;
    copy: string;
    paste: string;
    duplicate: string;
    deleteElement: string;
    selectAll: string;
    appearanceSection: string;
    opacityLabel: string;
    cornerRadiusLabel: string;
    borderLabel: string;
    borderWidthLabel: string;
    shadowLabel: string;
    shadowNone: string;
    shadowSoft: string;
    shadowMedium: string;
    shadowStrong: string;
    shadowCustom: string;
    visualEditorHint: string;
    sharedLayoutHint: string;
    inlineLayoutHint: string;
    layerLayoutHint: string;
    inspect: string;
    deselect: string;
    agentWatching: string;
    agentWatchingTooltip: string;
    agentNotWatching: string;
    agentNotWatchingTooltip: string;
    contentSection: string;
    typographySection: string;
    textColor: string;
    backgroundColor: string;
    imageSection: string;
    imagePlaceholderSection: string;
    elementTextPlaceholder: string;
    sizeLabel: string;
    weightLabel: string;
    weightLight: string;
    weightRegular: string;
    weightMedium: string;
    weightSemibold: string;
    weightBold: string;
    weightExtrabold: string;
    styleLabel: string;
    boldAria: string;
    italicAria: string;
    lineHeightLabel: string;
    trackingLabel: string;
    alignLabel: string;
    clearAria: string;
    replace: string;
    replaceImageDialogTitle: string;
    /** template: "Pick an asset from {path}." */
    replaceImageDescription: string;
    pickerLoading: string;
    pickerEmpty: string;
    placeholderHintLabel: string;
    crop: string;
    cropDialogTitle: string;
    cropDialogDescription: string;
    cropFitCover: string;
    cropFitContain: string;
    cropApply: string;
    commentMode: string;
    commentPlaceholder: string;
    commentPost: string;
    /** templates: "{count} unsaved change" / "{count} unsaved changes" */
    unsavedChanges: Plural;
    /** templates: "{count} comment" / "{count} comments" */
    commentsCount: Plural;
    /** template: "line {n}" */
    commentLineLabel: string;
    commentRegionLabel: string;
    commentEmptyHint: string;
    commentsApplyHintPrefix: string;
    commentsApplyHintSuffix: string;
    commentDeleteAria: string;
    /** Prefix for the toast shown when a comment edit fails to write to disk. */
    commentUpdateFailed: string;
    /** Prefix for the toast shown when a comment fails to write to disk. */
    commentAddFailed: string;
    commentRegionNoTarget: string;
    /** Prefix for the toast shown when one or more buffered edits fail to write to disk. */
    saveFailed: string;
    decreaseFontSize: string;
    increaseFontSize: string;
  };

  stylePanel: {
    designTokens: string;
    draftBadge: string;
    unsavedTitle: string;
    closePanelAria: string;
    colorsSection: string;
    typographySection: string;
    shapeSection: string;
    backgroundLabel: string;
    textLabel: string;
    accentLabel: string;
    displayFontLabel: string;
    bodyFontLabel: string;
    heroLabel: string;
    bodyLabel: string;
    radiusLabel: string;
    designToggle: string;
    designToggleTitle: string;
    fontPresetCustom: string;
    shuffleAria: string;
    shuffleTitle: string;
  };

  asset: {
    devOnlyMessage: string;
    sectionAria: string;
    eyebrow: string;
    scopeSlide: string;
    scopeGlobal: string;
    /** templates: "{count} file" / "{count} files" */
    fileCount: Plural;
    createdAt: string;
    modifiedAt: string;
    nameColumn: string;
    typeColumn: string;
    sizeColumn: string;
    statusColumn: string;
    sortAria: string;
    /** template: "Sort by {column}" */
    sortByColumn: string;
    sortAscending: string;
    sortDescending: string;
    assetSearchPlaceholder: string;
    clearAssetSearch: string;
    usageFilterAria: string;
    usageAll: string;
    usageUsed: string;
    usageUnused: string;
    typeFilterAria: string;
    typeAll: string;
    typeImage: string;
    typeFont: string;
    typeVideo: string;
    typeOther: string;
    gridViewAria: string;
    listViewAria: string;
    gridColumnsAria: string;
    /** template: "{count} columns" */
    gridColumnsValue: string;
    noMatchingAssets: string;
    noMatchingAssetsHint: string;
    clearFilters: string;
    searchLogos: string;
    searchFonts: string;
    upload: string;
    dropToUpload: string;
    loading: string;
    noAssetsYet: string;
    noAssetsHintPrefix: string;
    noAssetsHintSuffix: string;
    nameAlreadyExists: string;
    /** template: "Preview {name}" */
    previewAria: string;
    /** template: "Actions for {name}" */
    actionsAria: string;
    previewMenuItem: string;
    renameMenuItem: string;
    deleteMenuItem: string;
    conflictTitle: string;
    /** template: "{name} is already in the assets folder." */
    conflictDescription: string;
    conflictReplace: string;
    conflictRenameCopy: string;
    deleteAssetTitle: string;
    /** template: "Delete {name}? Imports referencing this file in the slide will break." */
    deleteAssetDescription: string;
    /** template: "{name} is used in {count} place across {slides} slide." (singular/plural via {count}/{slides}) */
    deleteAssetInUseDescription: string;
    deleteAssetInUseHint: string;
    deleteAndRevert: string;
    /** template: "Couldn't revert usage in {slideId}." */
    toastRevertFailed: string;
    /** template: "Deleted {name} and reverted {count} usage." */
    toastDeletedWithRevert: string;
    noPreview: string;
    importHintComment: string;
    importHintSemi: string;
    logoSearchTitle: string;
    logoSearchPoweredByPrefix: string;
    logoSearchPlaceholder: string;
    logoSearchErrorTitle: string;
    logoSearchErrorBody: string;
    /** template: 'No logos for "{query}"' */
    logoSearchNoResults: string;
    logoSearchEmpty: string;
    logoSearchEmptyHintPrefix: string;
    logoSearchEmptyHintSuffix: string;
    logoVariantLight: string;
    logoVariantDark: string;
    fontSearchTitle: string;
    fontSearchPoweredByPrefix: string;
    fontSearchPlaceholder: string;
    fontSearchPreviewPlaceholder: string;
    fontSearchErrorTitle: string;
    fontSearchErrorBody: string;
    /** template: 'No fonts for "{query}"' */
    fontSearchNoResults: string;
    fontSearchEmpty: string;
    fontSearchEmptyHintPrefix: string;
    fontSearchEmptyHintSuffix: string;
    fontWeightLabel: string;
    fontPreviewSample: string;
    /** template: "Upload failed ({status})" */
    toastUploadFailed: string;
    /** template: "Replaced {name}" */
    toastReplaced: string;
    /** template: "Uploaded as {name}" */
    toastUploadedAs: string;
    /** template: "Uploaded {name}" */
    toastUploaded: string;
    /** template: "Rename failed ({status})" */
    toastRenameFailed: string;
    /** template: "Renamed to {name}" */
    toastRenamed: string;
    /** template: "Delete failed ({status})" */
    toastDeleteFailed: string;
    /** template: "Deleted {name}" */
    toastDeleted: string;
    toastDownloadFailed: string;
    toastFontDownloadFailed: string;
    toastSearchFailed: string;
  };

  thumbnailRail: {
    pages: string;
    /** template: "Go to page {n}" */
    goToPageAria: string;
    duplicatePage: string;
    deletePage: string;
    /** template: "Page {n} actions" */
    pageActionsAria: string;
    /** template: "Duplicated page {n}" */
    toastDuplicated: string;
    /** template: "Deleted page {n}" */
    toastDeleted: string;
    toastDuplicateFailed: string;
    addPage: string;
    toastAddFailed: string;
    toastDeleteFailed: string;
    resizeRail: string;
    transitionIndicator: string;
    stepsIndicator: string;
    overviewAria: string;
    /** template: "Scroll up to current page {n}" */
    scrollUpToCurrentPage: string;
    /** template: "Scroll down to current page {n}" */
    scrollDownToCurrentPage: string;
  };

  pdfToast: {
    title: string;
    /** template: "Processing page {current} of {total}" */
    processing: string;
    printing: string;
    saving: string;
    done: string;
  };

  pptxToast: {
    title: string;
    /** template: "Rendering page {current} of {total}" */
    processing: string;
    generating: string;
    done: string;
  };

  update: {
    available: string;
    cardFallbackTitle: string;
    updateNow: string;
    whatsNew: string;
    dismiss: string;
    later: string;
    gotIt: string;
    whatsNewIn: string;
    updatedTo: string;
    fixes: string;
    stepInstall: string;
    stepSync: string;
    stepRestart: string;
    keepTabOpen: string;
    restartToFinish: string;
    failed: string;
    restartFailed: string;
    notesUnavailable: string;
    fullChangelog: string;
    commandUpdate: string;
  };

  commandMenu: {
    trigger: string;
    triggerAria: string;
    triggerTooltip: string;
    placeholder: string;
    slidePlaceholder: string;
    empty: string;
    groupSlides: string;
    groupFolders: string;
    groupNavigation: string;
    groupPresent: string;
    groupDeck: string;
    groupExport: string;
    groupPages: string;
    groupAppearance: string;
    groupDeveloper: string;
    /** template: "Page {n}" */
    goToPage: string;
    overview: string;
    designPanel: string;
    backToSlides: string;
    /** template: "Theme: {name}" */
    themeItem: string;
    /** template: "Language: {name}" */
    languageItem: string;
    hintNavigate: string;
    hintSelect: string;
    hintClose: string;
  };

  themeToggle: {
    toggleAria: string;
    title: string;
    light: string;
    dark: string;
    system: string;
  };

  languageToggle: {
    toggleAria: string;
    title: string;
  };

  imagePlaceholder: {
    dropOverlay: string;
    uploading: string;
    uploadFailed: string;
  };

  notesDrawer: {
    toggle: string;
    /** template: "page {n}/{total}" */
    pageLabel: string;
    placeholder: string;
    statusSaving: string;
    statusSaved: string;
    /** template: "Save failed: {msg}" */
    statusError: string;
  };

  speakersDrawer: {
    toggle: string;
    nobody: string;
    solo: string;
    shared: string;
    onPage: string;
    sharedHint: string;
    soloHint: string;
    addToPage: string;
    newSpeaker: string;
    priority: string;
    raisePriority: string;
    lowerPriority: string;
    notes: string;
    notesPlaceholder: string;
    copyPrevious: string;
    clearPage: string;
    manage: string;
    done: string;
    removeFromPage: string;
    removeSpeaker: string;
    renameSpeaker: string;
    emptyRoster: string;
    add: string;
  };

  themes: {
    title: string;
    noThemesTitle: string;
    noThemesHintPrefix: string;
    noThemesHintSuffix: string;
    noDemoYet: string;
    noDemoHintPrefix: string;
    noDemoHintSuffix: string;
    backToGallery: string;
    /** template: "page {n}/{total}" */
    pageOf: string;
    nextPageAria: string;
    prevPageAria: string;
    /** template: "Open theme {name}" */
    openThemeAria: string;
    usedBy: string;
    usedByEmpty: string;
    expandPrompt: string;
    collapsePrompt: string;
    galleryHintPrefix: string;
    galleryHintSuffix: string;
    /** template: "{count} pages" */
    pageCount: Plural;
    /** template: "Used by {count} slides" */
    usedByCount: Plural;
    modeDark: string;
    modeLight: string;
    prompt: string;
    palette: string;
    copyPrompt: string;
    copied: string;
    copyFailed: string;
    /** template: "Copy {hex}" */
    copyColorAria: string;
    previewAria: string;
    /** template: "Go to page {n}" */
    goToPageAria: string;
  };

  agent: {
    title: string;
    open: string;
    openTitle: string;
    close: string;
    newSession: string;
    sessions: string;
    noSessions: string;
    deleteSession: string;
    historyThisDeck: string;
    historyOtherDecks: string;
    historyEmptyHint: string;
    sessionRunning: string;
    /** template: "Ask {provider} to create or edit slides…" */
    composerPlaceholder: string;
    send: string;
    stop: string;
    working: string;
    /** template: "Page {n}" */
    contextPage: string;
    contextSelection: string;
    /** plural, template: "{count} comments" */
    pendingComments: Plural;
    applyComments: string;
    /** template: "Apply with {provider}" */
    applyCommentsWith: string;
    createDeck: string;
    /** template: "Create a deck with {provider}" */
    createDeckWith: string;
    quickCreate: string;
    quickCreateHint: string;
    quickApply: string;
    quickApplyHint: string;
    quickTheme: string;
    quickThemeHint: string;
    quickEdit: string;
    quickEditHint: string;
    emptyTitle: string;
    emptyHint: string;
    questionSubmit: string;
    questionOther: string;
    questionOtherPlaceholder: string;
    questionCancelled: string;
    permissionTitle: string;
    allow: string;
    deny: string;
    allowed: string;
    denied: string;
    permissionMode: string;
    permissionModes: Record<AgentPermissionMode, string>;
    permissionHints: Record<AgentPermissionMode, string>;
    permissionHintsCodex: Record<AgentPermissionMode, string>;
    /** template: "{seconds}s" */
    errorEyebrow: string;
    statusLoading: string;
    disabled: string;
    connectTitle: string;
    connectDescription: string;
    connect: string;
    connecting: string;
    connected: string;
    /** template: "Adds {pkg} to this workspace with {pm}." */
    connectInstallHint: string;
    /** template: "CLI found · v{version}" */
    cliFound: string;
    cliFoundNoVersion: string;
    cliMissing: string;
    /** template: "Install the {name} CLI and sign in once; the panel reuses its login." */
    cliHint: string;
    needCliTitle: string;
    needCliDescription: string;
    checkAgain: string;
    retry: string;
    /** template: "{name} connected" */
    toastConnected: string;
    /** template: "Could not install {pkg}" */
    toastConnectFailed: string;
    manageConnections: string;
    backToChat: string;
    toastSendFailed: string;
    newDeckTitle: string;
    newDeckHint: string;
    newDeckPlaceholder: string;
    toastCreateDeckFailed: string;
    steps: Plural;
    questionSkip: string;
    copyMessage: string;
    copied: string;
    editMessage: string;
    cancelEdit: string;
    sendEdit: string;
    editHint: string;
    modelDefault: string;
    reasoning: string;
    effortAuto: string;
    effortFaster: string;
    effortSmarter: string;
    efforts: Record<AgentEffort, string>;
    /** template: "{provider} is editing" */
    presenceEditing: string;
    presenceThinking: string;
    presenceWaiting: string;
  };

  share: {
    eyebrow: string;
    title: string;
    description: string;
    buttonLabel: string;
    publicLinkLabel: string;
    statusActive: string;
    statusPrivate: string;
    enable: string;
    disable: string;
    copyLink: string;
    copied: string;
    openPreview: string;
    resetLink: string;
    /** template: "Start at current slide (page {n})" */
    startAtPage: string;
    visitorHint: string;
    toastEnabled: string;
    toastDisabled: string;
    toastReset: string;
    toastCopied: string;
    toastFailed: string;
    unavailableTitle: string;
    unavailableDescription: string;
  };

  live: {
    title: string;
    intro: string;
    qa: string;
    both: string;
    slides: string;
    remote: string;
    start: string;
    end: string;
    failed: string;
    shareTitle: string;
    shareWhy: string;
    shareButton: string;
    shareAsking: string;
    shareLive: string;
    shareDeclined: string;
    shareStopped: string;
    shareFailed: string;
    shareUnsupported: string;
    shareBefore: string;
    shareAtMain: string;
    shareFocus: string;
    audience: string;
    presenters: string;
    notes: string;
    privateNote: string;
    scan: string;
    scanAsk: string;
    scanFollow: string;
    scanBoth: string;
    speakerNotes: string;
    noScript: string;
    nextUp: string;
    myNotes: string;
    tabNotes: string;
    tabQuestions: string;
    tabPages: string;
    qrShort: string;
    textSize: string;
    elapsed: string;
    showQr: string;
    hideQr: string;
    copy: string;
    copyHint: string;
    local: string;
    privateLink: string;
    name: string;
    priority: string;
    priorityHint: string;
    current: string;
    page: string;
    inControl: string;
    controller: string;
    ask: string;
    anonymous: string;
    send: string;
    questions: string;
    popular: string;
    latest: string;
    empty: string;
    vote: string;
    answer: string;
    answered: string;
    reopen: string;
    connecting: string;
    ended: string;
    paused: string;
    waiting: string;
    fullscreen: string;
    denied: string;
    limit: string;
    busy: string;
    qaHint: string;
    bothHint: string;
    slidesHint: string;
    remoteHint: string;
    starting: string;
    preview: string;
    noViewers: string;
    watching: string;
    endConfirm: string;
    showOnScreen: string;
    hideFromScreen: string;
    onScreen: string;
    clearScreen: string;
    audienceQuestion: string;
    openCount: string;
    emptyHint: string;
    emptyHostHint: string;
    laser: string;
    laserHint: string;
    failedSignIn: string;
    failedOwner: string;
    failedUnavailable: string;
    speakersTitle: string;
    speakersHint: string;
    speakersNone: string;
    speakerPages: string;
    editSpeakers: string;
  };

  audienceQr: {
    title: string;
    menu: string;
    description: string;
    place: string;
    places: Record<'top-left' | 'top-right' | 'center' | 'bottom-left' | 'bottom-right', string>;
    size: string;
    sizes: Record<'sm' | 'md' | 'lg', string>;
    theme: string;
    themes: Record<'light' | 'dark' | 'accent', string>;
    captions: string;
    captionsHint: string;
    custom: string;
    customPlaceholder: string;
    pageLanguage: string;
    followPhone: string;
    reset: string;
    done: string;
  };
  mobile: {
    undo: string;
    redo: string;
    saving: string;
    saved: string;
    pending: string;
    saveFailed: string;
    pageOf: string;
    tabInsert: string;
    tabFormat: string;
    tabDesign: string;
    tabMotion: string;
    tabNotes: string;
    close: string;
    done: string;
    editText: string;
    photo: string;
    library: string;
    pageSection: string;
    elementSection: string;
    moveEarlier: string;
    moveLater: string;
    fixedLayout: string;
    resizePanel: string;
    alignCycle: string;
    formatHint: string;
    notesTitle: string;
    emptySelection: string;
    selectionActions: string;
    quickFormat: string;
    keyboardBar: string;
    pages: string;
    startEditing: string;
    newPresentation: string;
  };
  signIn: {
    title: string;
    subtitle: string;
    ssoButton: string;
    ssoRedirecting: string;
    email: string;
    password: string;
    activationCode: string;
    signIn: string;
    signingIn: string;
    createAccount: string;
    creatingAccount: string;
    toRegister: string;
    toSignIn: string;
    contact: string;
    loading: string;
    unavailable: string;
    failed: string;
  };
  compose: {
    title: string;
    close: string;
    back: string;
    next: string;
    stepOf: string;
    stepUseCase: string;
    stepDetails: string;
    stepLook: string;
    stepMotion: string;
    stepStart: string;
    stepOutline: string;
    titleLabel: string;
    titlePlaceholder: string;
    subtitleLabel: string;
    authorLabel: string;
    authorPlaceholder: string;
    optional: string;
    lengthLabel: string;
    lengths: {
      short: string;
      standard: string;
      long: string;
    };
    slideCount: string;
    languageLabel: string;
    suggested: string;
    stillName: string;
    stillDescription: string;
    startOutline: string;
    startOutlineDescription: string;
    startEditing: string;
    startEditingDescription: string;
    create: string;
    creating: string;
    created: string;
    createFailed: string;
    titleRequired: string;
    writeForMe: string;
    briefLabel: string;
    briefPlaceholder: string;
    briefSend: string;
    drafting: string;
    draftPrivacy: string;
    draftsLeft: string;
    draftDone: string;
    draftFailed: string;
    undo: string;
    preview: string;
    addSlide: string;
    slideLabel: string;
    moveUp: string;
    moveDown: string;
    duplicate: string;
    remove: string;
    slideActions: string;
    locked: string;
    lockedHint: string;
    syntaxHelp: string;
    syntax: {
      title: string;
      point: string;
      cards: string;
      stat: string;
      steps: string;
      columns: string;
      quote: string;
      notes: string;
      hint: string;
    };
    chips: {
      slide: string;
      point: string;
      number: string;
      quote: string;
      columns: string;
      notes: string;
    };
    layouts: {
      cover: string;
      section: string;
      statement: string;
      'headline-bullets': string;
      'big-stat': string;
      'split-columns': string;
      'cards-grid': string;
      timeline: string;
      quote: string;
      code: string;
      custom: string;
    };
    sampleChip: string;
    outlineTitle: string;
    outlineToggle: string;
    outlineClose: string;
    outlineSaving: string;
    outlineSaved: string;
    outlineFailed: string;
    outlineCode: string;
    outlineLoading: string;
    newSlideText: string;
  };
  motion: {
    title: string;
    toggle: string;
    toggleTitle: string;
    closeAria: string;
    scopeLabel: string;
    scopePage: string;
    scopeDeck: string;
    styleSection: string;
    suggested: string;
    styles: Record<
      | 'subtle'
      | 'editorial'
      | 'keynote'
      | 'cascade'
      | 'cinematic'
      | 'swiss'
      | 'momentum'
      | 'playful',
      { name: string; description: string }
    >;
    rhythmSection: string;
    pace: string;
    paces: Record<'relaxed' | 'balanced' | 'brisk', string>;
    build: string;
    builds: Record<'auto' | 'click', string>;
    buildHint: string;
    transition: string;
    /** template: "Matched · {name}" */
    transitionMatched: string;
    transitionNames: Record<
      'none' | 'fade' | 'dip' | 'rise' | 'slide' | 'zoom' | 'wipe' | 'blur' | 'morph',
      string
    >;
    sequenceSection: string;
    roles: Record<
      'eyebrow' | 'title' | 'subtitle' | 'stat' | 'body' | 'item' | 'media' | 'hero' | 'chrome',
      string
    >;
    onClick: string;
    stillNote: string;
    empty: string;
    /** template: "Reading {count} pages…" */
    reading: string;
    readFailed: string;
    deckNote: string;
    preview: string;
    stopPreview: string;
    apply: string;
    /** template: "Apply to {count} pages" */
    applyDeck: string;
    applied: string;
    applying: string;
    remove: string;
    /** template: "Animated {count} elements" */
    doneCount: string;
    removedDone: string;
    undo: string;
    failed: string;
    /** template: "{count} elements could not be changed" */
    partial: string;
  };
  importZip: {
    buttonLabel: string;
    eyebrow: string;
    title: string;
    description: string;
    dropOverlay: string;
    dropzoneTitle: string;
    dropzoneHint: string;
    chooseFile: string;
    parsing: string;
    noDecksFound: string;
    noDecksHint: string;
    /** template: "{count} pages" */
    pagesCount: string;
    /** template: "{count} assets" */
    assetsCount: string;
    slugLabel: string;
    willUpdate: string;
    uploadingDeck: string;
    /** template: "Uploading assets ({current}/{total})…" */
    uploadingAssets: string;
    importedBadge: string;
    updatedBadge: string;
    openDeck: string;
    chooseAnother: string;
    /** template: "Import ({count})" */
    importAction: string;
    importing: string;
    /** template: "Imported {count} presentation(s)" */
    toastSuccess: string;
    toastFailed: string;
  };
};

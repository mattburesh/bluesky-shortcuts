import config from '../config/shortcuts.json';
import KeyboardShortcutManager from './keyboard-handler';
import ShortcutsModal from './shortcuts-modal';
import DOMUtils from './dom-utils';
import {
    FEED_ITEM_SELECTOR,
    FEED_LIST_SELECTOR,
    HIGHLIGHTED_LINK_CLASS,
    HIGHLIGHTED_LINK_SELECTOR,
    HOME_TAB_CONTAINER_SELECTOR,
    MENU_ITEM_SELECTOR,
    THREAD_ITEM_SELECTOR,
} from './selectors';
import Logger from '../utils/logger';
import Settings from '../utils/settings';
import AppState from './state-management';
import * as css from "../../assets/style.css";

class BlueSkyShortcuts {
    constructor() {
        this.logger = new Logger({
            debugMode: process.env.NODE_ENV !== 'production',
            prefix: '[BlueSky Shortcuts]',
            logLevel: process.env.NODE_ENV !== 'production' ? 'debug' : 'warn'
        });

        window.__bskyShortcuts = this;

        this.lastNavigatedPath = AppState.getCurrentPath();
        this.photoNavPending = false;

        this.appState = new AppState();
        this.initialize().catch(error => {
            this.logger.error('Failed to initialize extension: ', error);
        })
    }

    async initialize() {
        try {
            await Promise.all([this.waitForAppLoad(), Settings.load()]);
            this.logger.debug('App loaded, starting initialization');

            await this.initializeComponents();

            this.setupEventListeners();

            if (window.location.pathname === '/') {
                await this.initializeFeedTabs();
            }

            this.logger.debug('Extension initialization complete');
        } catch (error) {
            this.logger.debug('Extension initialization failed', error);
            throw error;
        }
    }

    async initializeComponents() {
        this.shortcutsModal = new ShortcutsModal();

        this.keyboardShortcutManager = new KeyboardShortcutManager(this.createActionMap());

        this.appState.subscribe(this.handleStateChange.bind(this));
    }

    setupEventListeners() {
        this.boundCleanup = () => this.cleanup();
        this.boundHandleNavigation = () => this.handleNavigation(AppState.getCurrentPath());
        this.boundHandleVisibilityChange = () => {
            if (!document.hidden && window.location.pathname === '/') {
                this.initializeFeedTabs(true);
            }
        };

        this.boundHandlePhotoClick = (event) => this.handlePhotoClick(event);

        window.addEventListener('unload', this.boundCleanup);
        window.addEventListener('popstate', this.boundHandleNavigation);
        document.addEventListener('visibilitychange', this.boundHandleVisibilityChange);
        document.addEventListener('click', this.boundHandlePhotoClick, true);
    }

    async waitForAppLoad() {
        await DOMUtils.waitForElement('div#root > div:not(#splash)');
    }

    async initializeFeedTabs(forceUpdate = false) {
        if (this._initializeTimeout) {
            clearTimeout(this._initializeTimeout);
        }

        if (this._initializing) {
            return;
        }
        this._initializing = true;

        try {
            await DOMUtils.waitForElement(DOMUtils.getFeedTabSelector());
            const feedTabs = DOMUtils.getFeedTabs().map((tab, index) => {
                if (!tab._hasClickListener) {
                    tab.addEventListener('click', () => {
                        this.handleFeedTabClick(index);
                    });
                    tab._hasClickListener = true;
                }

                return {
                    element: tab,
                    isActive: DOMUtils.isFeedTabActive(tab)
                };
            });
            // Only update the state if it hasn't been initialized yet
            if (!this.appState.state.feedTabs?.length || forceUpdate) {
                const currentFeedIndex = feedTabs.findIndex(tab => tab.isActive);
                this.appState.updateState({
                    feedTabs,
                    currentFeedIndex: currentFeedIndex === -1 ? 0 : currentFeedIndex
                });
            }
        } catch (error) {
            this.logger.error('Failed to initialize feed tabs', error);
            throw error;
        } finally {
            this._initializing = false;
        }
    }

    createActionMap() {
        return {
            [config.shortcuts.nextPost]: {
                action: () => this.navigatePosts(1)
            },
            [config.shortcuts.previousPost]: {
                action: () => this.navigatePosts(-1)
            },
            [config.shortcuts.likePost]: {
                action: this.likePost.bind(this)
            },
            [config.shortcuts.replyToPost]: {
                action: this.replyToPost.bind(this)
            },
            [config.shortcuts.repostPost]: {
                action: this.repostPost.bind(this),
                allowedModifiers: ['shift']
            },
            [config.shortcuts.cycleFeed]: {
                action: this.cycleFeed.bind(this),
                allowedModifiers: ['shift']
            },
            [config.shortcuts.cycleLink]: {
                action: this.cycleLink.bind(this),
                allowedModifiers: ['shift']
            },
            [config.shortcuts.openPost]: {
                action: this.openPost.bind(this)
            },
            [config.shortcuts.focusSearch]: {
                action: this.focusSearch.bind(this)
            },
            [config.shortcuts.togglePhoto]: {
                action: this.togglePhoto.bind(this)
            },
            [config.shortcuts.loadMore]: {
                action: this.loadMore.bind(this)
            },
            [config.shortcuts.accountSwitcher]: {
                action: this.switchAccount.bind(this),
                requiredModifiers: ['alt']
            },
            [config.shortcuts.showShortcuts]: {
                action: () => this.shortcutsModal.toggle(),
                allowedModifiers: ['shift']
            },
            [config.shortcuts.goHome]: {
                action: () => this.navigateTo('/')
            },
            [config.shortcuts.goProfile]: {
                action: this.goProfile.bind(this)
            },
            [config.shortcuts.goUserProfile]: {
                action: this.goUserProfile.bind(this)
            },
            [config.shortcuts.goNotifications]: {
                action: () => this.navigateTo('/notifications')
            },
            [config.shortcuts.goChat]: {
                action: () => this.navigateTo('/messages')
            },
            [config.shortcuts.goFeeds]: {
                action: () => this.navigateTo('/feeds')
            },
            [config.shortcuts.goLists]: {
                action: () => this.navigateTo('/lists')
            },
            [config.shortcuts.goSettings]: {
                action: () => this.navigateTo('/settings')
            },
            [config.shortcuts.followUser]: {
                action: this.followUser.bind(this)
            },
            [config.shortcuts.hidePost]: {
                action: () => this.handleOptionsAction('hide post', 'postDropdownHideBtn')
            },
            [config.shortcuts.savePost]: {
                action: this.savePost.bind(this)
            },
            [config.shortcuts.blockAccount]: {
                action: () => this.handleOptionsAction('block account', 'postDropdownBlockBtn')
            },
            [config.shortcuts.muteAccount]: {
                action: () => this.handleOptionsAction('mute account', 'postDropdownMuteBtn')
            },
            [config.shortcuts.reportPost]: {
                action: () => this.handleOptionsAction('report post', 'postDropdownReportBtn')
            },
            [config.shortcuts.copyPostText]: {
                action: () => this.handleOptionsAction('copy post text', 'postDropdownCopyTextBtn')
            }
        };
    }

    navigateTo(path) {
        try {
            const currentPath = window.location.pathname;
            if (currentPath === path) {
                this.logger.debug('Already on path:', path);
                return;
            }

            this.logger.debug('Navigating to:', path);

            window.location.href = `https://bsky.app${path}`;

            this.handleNavigation(path);
        } catch (error) {
            this.logger.error('Navigation failed: ', error);
        }
    }

    async handleStateChange(state) {
        this.logger.debug('State changed:', state);
    }

    handleNavigation(newPath, forceUpdate = false) {
        this.logger.debug('Navigation occurred to:', newPath);

        const hasUnhandledNavigation = this.appState.state.location !== this.lastNavigatedPath;

        if (!forceUpdate && !hasUnhandledNavigation && newPath === this.lastNavigatedPath) {
            return;
        }
        this.lastNavigatedPath = newPath;

        const pathname = newPath.split('?')[0];

        if (this.appState.state.currentController) {
            this.appState.state.currentController.abort();
        }

        const isPostThread = /^\/profile\/[^/]+\/post\//.test(pathname);
        const isFeedView = pathname === '/' || (pathname.startsWith('/profile/') && !isPostThread);
        this.appState.updateState({
            location: newPath,
            currentController: null,
            ...(isFeedView ? {} : { currentPost: null, currentLinkIndex: -1 })
        });

        const hasFeedTabs = pathname === '/' ||
            pathname.startsWith('/hashtag/') ||
            pathname.startsWith('/search');

        if (hasFeedTabs) {
            // Home tabs persist across SPA navigation, but hashtag/search tabs are
            // recreated on each visit, so always refresh the stored references.
            this.initializeFeedTabs(true).catch(error => {
                this.logger.error('Failed to initialize feed tabs after navigation', error);
            });
        } else if (this.appState.state.feedTabs?.length) {
            // Leaving a tabbed view: drop stale references so cycleFeed doesn't
            // click detached tab elements from the previous page.
            this.appState.updateState({ feedTabs: [], currentFeedIndex: 0 });
        }

        if (isPostThread) {
            const controller = new AbortController();
            this.appState.updateState({ currentController: controller });
            DOMUtils.waitForElement(THREAD_ITEM_SELECTOR, 5000, controller.signal)
                .then(() => new Promise(resolve => setTimeout(resolve, 200)))
                .then(() => {
                    if (controller.signal.aborted) return;
                    const currentUrl = window.location.href;
                    const threadItems = [...document.querySelectorAll(THREAD_ITEM_SELECTOR)]
                        .filter(el => el.offsetParent !== null);
                    const targetRkey = pathname.split('/').pop();
                    const targetHandle = pathname.match(/\/profile\/([^/]+)\/post\//)?.[1];
                    const mainPost = threadItems.find(item => {
                        const links = [...item.querySelectorAll('a[href]')];
                        return links.some(a => a.href === currentUrl)
                            || (targetRkey && links.some(a => a.href.includes(`/post/${targetRkey}`)));
                    }) ?? (targetHandle
                        ? threadItems.find(item => (item.getAttribute('data-testid') || '').includes(targetHandle))
                        : null
                    ) ?? threadItems[0];
                    if (mainPost) {
                        this.resetFocus();
                        this.appState.updateState({ currentPost: mainPost, currentLinkIndex: -1 });
                        DOMUtils.safelyScrollIntoView(mainPost, { behavior: 'instant', onlyIfAligned: true });
                    }
                })
                .catch(error => {
                    if (error !== 'cancelled') {
                        this.logger.error('Failed to select post in thread', error);
                    }
                });
        } else {
            setTimeout(() => this.selectNearestVisiblePost(), 50);
        }
    }

    async moveToPhotoPost(direction) {
        if (this.photoNavPending) return;

        const { currentPost } = this.appState.state;
        const target = DOMUtils.findPhotoPost(DOMUtils.findVisiblePosts(), currentPost, direction);
        if (!target) {
            this.logger.debug('No photo post found');
            return;
        }

        this.photoNavPending = true;
        try {
            await DOMUtils.closeLightbox();

            this.resetFocus();
            this.appState.updateState({ currentPost: target, currentLinkIndex: -1 });
            DOMUtils.safelyScrollIntoView(target, { behavior: 'instant' });
            DOMUtils.getPostPhoto(target).click();

            await DOMUtils.waitForLightbox(500);
        } catch (error) {
            this.logger.error('Failed to move to photo post', error);
        } finally {
            this.photoNavPending = false;
        }
    }

    handlePhotoClick(event) {
        if (DOMUtils.isLightboxOpen()) return;

        DOMUtils.waitForLightbox(200)
            .then(() => {
                const posts = DOMUtils.findVisiblePosts();
                const post = posts.find(candidate => candidate.contains(event.target));
                if (!post || !DOMUtils.getPostPhoto(post)) return;

                if (post !== this.appState.state.currentPost) {
                    this.resetFocus();
                    this.appState.updateState({ currentPost: post, currentLinkIndex: -1 });
                    DOMUtils.safelyScrollIntoView(post, { skipScroll: true });
                }
                this.preloadNextPhoto(posts);
            })
            .catch(() => {});
    }

    preloadNextPhoto(posts) {
        if (!Settings.get('preloadNextImage')) return;

        const nextPost = DOMUtils.findPhotoPost(posts, this.appState.state.currentPost, 1);
        if (nextPost) {
            DOMUtils.preloadPostPhoto(nextPost);
        }
    }

    navigatePosts(direction) {
        if (this.photoNavPending || DOMUtils.isLightboxOpen()) {
            this.moveToPhotoPost(direction);
        } else if (this.reselectIfScrolledAway()) {
            return;
        } else if (direction > 0) {
            this.moveToNextPost();
        } else {
            this.moveToPreviousPost();
        }
    }

    /**
     * If the user scrolled away from the selected post, select
     * the post nearest the placement line so navigation and post
     * actions never act on a post the user can't see.
     * @returns {boolean} Whether a post was reselected
     */
    reselectIfScrolledAway() {
        const { currentPost } = this.appState.state;
        if (!currentPost || (DOMUtils.isValidElement(currentPost) && DOMUtils.isInViewport(currentPost))) {
            return false;
        }

        return this.selectNearestVisiblePost({ behavior: 'instant' }) !== null;
    }

    moveToNextPost() {
        const visiblePosts = DOMUtils.findVisiblePosts();

        if (!visiblePosts.length) {
            this.logger.warn('No visible posts found');
            return;
        }

        const { currentPost } = this.appState.state;
        let nextPost;

        if (!currentPost || !DOMUtils.isValidElement(currentPost)) {
            nextPost = visiblePosts[0]
        } else {
            const currentIndex = visiblePosts.indexOf(currentPost);
            if (currentIndex === -1) {
                nextPost = DOMUtils.findPostByCurrentPosition(visiblePosts, currentPost);
            } else {
                const nextIndex = Math.min(currentIndex + 1, visiblePosts.length - 1);
                nextPost = visiblePosts[nextIndex];
            }
        }

        this.resetFocus();
        this.appState.updateState({ currentPost: nextPost, currentLinkIndex: -1 });
        DOMUtils.safelyScrollIntoView(nextPost, { behavior: 'instant' });

        if (nextPost) {
            nextPost.tabIndex = 0;
            nextPost.focus({ preventScroll: true });
        }
    }

    moveToPreviousPost() {
        const visiblePosts = DOMUtils.findVisiblePosts();

        if (!visiblePosts.length) {
            this.logger.warn('No visible posts found');
            return;
        }

        const { currentPost } = this.appState.state;
        let prevPost;

        if (!currentPost || !DOMUtils.isValidElement(currentPost)) {
            prevPost = visiblePosts[0]
        } else {
            const currentIndex = visiblePosts.indexOf(currentPost);
            if (currentIndex === -1) {
                prevPost = DOMUtils.findPostByCurrentPosition(visiblePosts, currentPost);
            } else {
                const previousIndex = Math.max(currentIndex - 1, 0);
                prevPost = visiblePosts[previousIndex];
            }
        }

        this.resetFocus();
        this.appState.updateState({ currentPost: prevPost, currentLinkIndex: -1 });
        DOMUtils.safelyScrollIntoView(prevPost, { behavior: 'instant' });

        if (prevPost) {
            prevPost.tabIndex = 0;
            prevPost.focus({ preventScroll: true });
        }
    }

    selectNearestVisiblePost(scrollOptions = { skipScroll: true }) {
        try {
            const visiblePosts = DOMUtils.findVisiblePosts();
            if (!visiblePosts.length) {
                this.logger.warn('No visible posts found');
                return null
            }

            const targetPost = DOMUtils.findPostNearestPlacement(visiblePosts);

            if (targetPost) {
                this.resetFocus();
                this.appState.updateState({
                    currentPost: targetPost,
                    currentLinkIndex: -1
                });

                DOMUtils.safelyScrollIntoView(targetPost, scrollOptions);
                return targetPost;
            }
        } catch (error) {
            this.logger.error('Failed to select first visible post', error);
        }

        return null;
    }

    likePost() {
        if (this.reselectIfScrolledAway()) return;
        const { currentPost } = this.appState.state;
        if (!currentPost) return;

        const like = currentPost.querySelector('[data-testid="likeBtn"]');
        like?.click()
    }

    replyToPost() {
        if (this.reselectIfScrolledAway()) return;
        const { currentPost } = this.appState.state;
        if (!currentPost) return;

        const reply = currentPost.querySelector('[data-testid="replyBtn"]');
        reply?.click()
    }

    repostPost(event) {
        if (this.reselectIfScrolledAway()) return;
        const { currentPost } = this.appState.state;
        if (!currentPost) return;

        const repostButton = currentPost.querySelector('[data-testid="repostBtn"]');
        if (!repostButton) {
            this.logger.warn('Repost button not found');
            return;
        }

        repostButton?.click();

        DOMUtils.waitForElement(MENU_ITEM_SELECTOR, 2000)
            .then(() => {
                const menuArray = Array.from(document.querySelectorAll(MENU_ITEM_SELECTOR));

                if (event.shiftKey) {
                    const quoteItem = menuArray.find(item => item.getAttribute('data-testid') === 'repostDropdownQuoteBtn');
                    quoteItem?.click();
                } else {
                    const repostItem = menuArray.find(item => item.getAttribute('data-testid') === 'repostDropdownRepostBtn');
                    repostItem?.click();
                }
            })
            .catch(error => {
                this.logger.error('Failed to find repost menu', error);
            });
    }

    savePost() {
        if (this.reselectIfScrolledAway()) return;
        const { currentPost } = this.appState.state;
        if (!currentPost) return;

        const saveBtn = currentPost.querySelector('[data-testid="postBookmarkBtn"]');

        if (saveBtn) {
            let toggledPost = currentPost

            // If the saved post was removed from the feed, move selection to the previous post
            let observer = new MutationObserver((mutationList, observer) => {
                for (const mutation of mutationList) {
                    // Filter: ignore svg effects
                    let did_remove_post = [...mutation.removedNodes].some(n => n.contains(toggledPost))
                    if (did_remove_post) {
                        // Select the previous sibling's post as the current post.
                        // (It is not guaranteed to be mutation.previousSibling, but should overlap it.)
                        const visiblePosts = DOMUtils.findVisiblePosts();
                        const previousPost = DOMUtils.findPostByCurrentPosition(visiblePosts, mutation.previousSibling);
                        this.appState.updateState({
                            currentPost: previousPost,
                            currentLinkIndex: -1
                        });
                        return
                    }
                }
            });

            observer.observe(document.body, { childList: true, subtree: true })

            saveBtn?.click()

            setTimeout(() => {
                // Saved post wasn't removed from any lists (or we already fired)
                observer.disconnect()
            }, 1000);
        }
    }

    followUser() {
        if (!window.location.pathname.startsWith('/search')) return;
        if (DOMUtils.getActiveTabText() !== 'People') return;
        if (this.reselectIfScrolledAway()) return;

        const { currentPost } = this.appState.state;
        if (!currentPost) return;

        const followBtn = currentPost.querySelector('button[aria-label*="Follow"]');
        followBtn?.click();
    }

    cycleFeed(event) {
        const tabElements = DOMUtils.getFeedTabs();

        if (!tabElements.length) {
            this.logger.warn('No feed tabs available');
            return;
        }

        const { feedTabs, currentFeedIndex } = this.appState.state;
        const storedMatches = feedTabs.length === tabElements.length &&
            feedTabs.every((tab, i) => tab.element === tabElements[i]);

        let activeIndex = storedMatches
            ? currentFeedIndex
            : tabElements.findIndex(tab => DOMUtils.isFeedTabActive(tab));
        if (activeIndex === -1) activeIndex = 0;

        const direction = event.shiftKey ? -1 : 1;
        const newIndex = (activeIndex + direction + tabElements.length) % tabElements.length;
        const targetTab = tabElements[newIndex];

        if (!targetTab) {
            this.logger.error('Invalid feed tab');
            return;
        }

        DOMUtils.clearPostSelection();
        this.appState.updateState({
            currentFeedIndex: newIndex,
            currentPost: null,
            feedTabs: tabElements.map((element, i) => ({
                element,
                isActive: i === newIndex
            }))
        });

        const loadPromise = this.waitForFeedLoad();

        targetTab.click();

        return loadPromise;
    }

    cycleLink(event) {
        if (this.reselectIfScrolledAway()) return;
        const { currentPost, currentLinkIndex } = this.appState.state;
        if (!currentPost ||!DOMUtils.isValidElement(currentPost)) return;

        this.logger.debug('Cylcling links');

        document.querySelectorAll(HIGHLIGHTED_LINK_SELECTOR).forEach(el => {
            el.classList.remove(HIGHLIGHTED_LINK_CLASS);
        });

        const contentSelectors = [
            '[data-testid*="postText"]',
            `${THREAD_ITEM_SELECTOR} > div:last-child > div:last-child > div:nth-child(2)`
        ]

        let foundContainer = false;
        let links = [];

        for (const selector of contentSelectors) {
            const content = currentPost.querySelector(selector);
            if (content) {
                foundContainer = true;
                links = [...content.querySelectorAll('a[role="link"][href]')];
                if (links.length) break;
            }
        }

        // Fallback for thread items where postText may be absent despite having inline links. 
        if (!foundContainer && currentPost.matches(THREAD_ITEM_SELECTOR)) {
            // The first child div is the header row (avatar + display name). Exclude its
            // links so profile links don't get cycled. Then dedupe by first occurrence.
            const header = currentPost.querySelector(':scope > div:first-child');
            const seenHrefs = new Set();
            links = [...currentPost.querySelectorAll('a[role="link"][href]')]
                .filter(link =>
                    !header?.contains(link) &&
                    !/\/profile\/[^/]+\/post\//.test(link.href)
                )
                .filter(link => {
                    if (seenHrefs.has(link.href)) return false;
                    seenHrefs.add(link.href);
                    return true;
                });
        }

        if (!links.length) {
            this.logger.debug('No links found in post.');
            return;
        }

        const direction = event.shiftKey ? -1 : 1;
        let newIndex = currentLinkIndex + direction;

        if (newIndex >= links.length) newIndex = -1;
        if (newIndex < -1) newIndex = links.length - 1;

        if (newIndex === -1) {
            this.appState.updateState({ currentLinkIndex: -1 });
            currentPost.focus();
        } else {
            const targetLink = links[newIndex];
            if (targetLink) {
                targetLink.classList.add(HIGHLIGHTED_LINK_CLASS);
                targetLink.focus();
                this.appState.updateState({ currentLinkIndex: newIndex });
            }
        }
    }

    handleFeedTabClick(index) {
        const { feedTabs } = this.appState.state;
        if (index === this.appState.state.currentFeedIndex) {
            return;
        }

        DOMUtils.clearPostSelection();
        this.appState.updateState({
            currentFeedIndex: index,
            currentPost: null,
            feedTabs: feedTabs.map((tab, i) => ({
                ...tab,
                isActive: i === index
            }))
        });

        return this.waitForFeedLoad();
    }

    waitForFeedLoad() {
        if (this.appState.state.currentController) {
            this.appState.state.currentController.abort();
        }

        const controller = new AbortController();
        this.appState.updateState({ currentController: controller });

        return new Promise((resolve, reject) => {
            DOMUtils.waitForElement(FEED_LIST_SELECTOR, 5000, controller.signal)
                .then(() => resolve())
                .catch(error => {
                    if (error === 'cancelled') {
                        this.logger.error('Cancelled loading feed', error);
                        resolve(null);
                    } else {
                        this.logger.error('Failed to load feed', error);
                        reject(error);
                    }
                });
        });
    }

    openPost() {
        if (this.reselectIfScrolledAway()) return;
        if (this.handleHighlightedLink()) {
            return;
        }

        const focusedPost = document.activeElement.matches(`${FEED_ITEM_SELECTOR}, ${THREAD_ITEM_SELECTOR}`)
            ? document.activeElement
            : this.appState.state.currentPost;

        if (!focusedPost || !DOMUtils.isValidElement(focusedPost)) {
            this.logger.debug('No valid focused post, attempting to select first visible post');
            return this.selectNearestVisiblePost();
        }

        // People/Feeds tab cards 
        if (focusedPost.tagName === 'A' && focusedPost.href) {
            DOMUtils.clearPostSelection();
            focusedPost.click();
            this.handleNavigation(focusedPost.pathname + focusedPost.search);
            return;
        }

        const postLinks = [...focusedPost.querySelectorAll('a[role="link"]')];

        const postLink = postLinks.find(link =>
            /^https:\/\/bsky\.app\/profile\/[^/]+\/post\/[a-zA-Z0-9]+$/.test(link.href) &&
            link.href !== window.location.href
        );

        if (postLink) {
            DOMUtils.clearPostSelection();
            postLink.click();
            this.handleNavigation(postLink.pathname + postLink.search);
        } else {
            // Fallback for embedded quote posts, which renders as div[role="link"]
            const quoteEmbed = focusedPost.querySelector('[role="link"][aria-label^="Post by "]');
            if (quoteEmbed) {
                DOMUtils.clearPostSelection();
                quoteEmbed.click();
                setTimeout(() => this.handleNavigation(AppState.getCurrentPath()), 100);
                return;
            }
            this.logger.warn('No valid post link found');
        }
    }

    handleHighlightedLink() {
        const { currentPost, currentLinkIndex } = this.appState.state;

        // Check for highlighted link class
        const highlightedLink = document.querySelector(HIGHLIGHTED_LINK_SELECTOR);
        if (highlightedLink) {
            this.resetFocus();
            highlightedLink.click();
            highlightedLink.classList.remove(HIGHLIGHTED_LINK_CLASS);
            return true;
        }

        return false;
    }

    togglePhoto() {
        if (this.photoNavPending) return;

        if (DOMUtils.isLightboxOpen()) {
            DOMUtils.closeLightbox();
            return;
        }

        if (DOMUtils.isDialogOpen()) return;
        if (this.reselectIfScrolledAway()) return;

        const { currentPost } = this.appState.state;
        if (!currentPost) return;

        const photoLink = DOMUtils.getPostPhoto(currentPost);

        if (photoLink) {
            photoLink.click();
        } else {
            this.logger.warn('No valid photo link found');
        }
    }

    focusSearch() {
        const selector = 'input[role="search"], input[enterkeyhint="search"], input[aria-label="Search"]';
        const searchInput = document.querySelector(selector);
        if (searchInput) {
            searchInput.focus();
            searchInput.select();
            return;
        }

        const anchorSelector = 'a[href="/search"]';
        const searchAnchor = document.querySelector(anchorSelector);
        if (searchAnchor) {
            searchAnchor.click();

            DOMUtils.waitForElement(selector)
                .then(element => {
                    element.focus();
                    element.select();
                })
                .catch(error => {
                    this.logger.error('Failed to find search input', error);
                });
        }
    }

    async loadMore() {
        // Prefer the "New posts" pill when present. Fall back to clicking the active feed tab. 
        const loadPostsButton = document.querySelector('div[data-testid="loadLatestBtn"] button') ?? null;
        const { feedTabs, currentFeedIndex } = this.appState.state;
        const activeTab = feedTabs?.[currentFeedIndex]?.element ?? null;
        const refreshTarget = loadPostsButton ?? (DOMUtils.isValidElement(activeTab) ? activeTab : null);

        if (!refreshTarget) {
            this.logger.debug('Nothing to refresh: no load-latest button and no active feed tab');
            return;
        }

        this.appState.updateState({ currentPost: null });

        const { currentController } = this.appState.state;
        if (currentController) {
            currentController.abort();
        }

        const newController = new AbortController();
        this.appState.updateState({ currentController: newController });

        refreshTarget.click();

        try {
            await DOMUtils.waitForElement(FEED_LIST_SELECTOR, 5000, newController.signal);
            await new Promise(resolve => setTimeout(resolve, 300));
            const visiblePosts = DOMUtils.findVisiblePosts();

            if (visiblePosts.length > 0) {
                const firstPost = visiblePosts[0];
                this.logger.debug('Selecting first post after loading new posts:', firstPost);
                this.appState.updateState({ currentPost: firstPost });
                DOMUtils.safelyScrollIntoView(firstPost);
            }
        } catch (error) {
            if (error !== 'cancelled') {
                this.logger.error('Failed to load new posts', error);
            }
        }
    }

    switchAccount() {
        const { lastAccount, knownAccounts } = this.appState.state;
        try {
            const profileButton = document.querySelector('button[aria-label="Switch accounts"]')
            if (!profileButton) {
                this.logger.warn('Can\'t switch accounts, profile button not found');
                return;
            }
            profileButton.click();

            DOMUtils.waitForElement('[role="menuitem"][aria-label^="Switch to"]', 50, null, { maxRetries: 0, retryDelay: 0 })
                .then(element => {
                    const accountOptions = Array.from(document.querySelectorAll('[role="menuitem"][aria-label^="Switch to"]'))

                    if (accountOptions.length === 0) {
                        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                        this.logger.info('No other accounts to switch to');
                        return;
                    }

                    const dropdownUsernames = accountOptions.map(opt => {
                        const label = opt.getAttribute('aria-label') || '';
                        const handle = label.substring(label.indexOf('@'));
                        return handle;
                    }).filter(Boolean);

                    // add accounts to state if they are missing
                    dropdownUsernames.forEach(username => {
                        if (!knownAccounts.includes(username)) {
                            knownAccounts.push(username);
                        }
                    });
                    knownAccounts.sort();

                    const currentIndex = knownAccounts.indexOf(lastAccount) || 0;
                    const nextIndex = (currentIndex + 1) % knownAccounts.length;
                    const nextUsername = knownAccounts[nextIndex];
                    const targetAccount = accountOptions.find(opt => {
                        const label = opt.getAttribute('aria-label') || '';
                        return label.includes(nextUsername)
                    });

                    this.appState.updateState({
                        knownAccounts: knownAccounts,
                        lastAccount: nextUsername
                    })

                    if (targetAccount) {
                        targetAccount.click();

                        this.logger.debug("switchAccount has just been called");

                        this.appState.updateState({
                            feedTabs: [],
                            currentFeedIndex: 0,
                            currentPost: null,
                            currentLinkIndex: -1,
                            currentController: null
                        });

                        setTimeout(async () => {
                            if (window.location.pathname === '/') {
                                try {
                                    // Remove the feed tab click listener
                                    const originalHandleFeedTabClick = this.handleFeedTabClick;
                                    this.handleFeedTabClick = () => { };

                                    const tabContainer = await DOMUtils.waitForElement(HOME_TAB_CONTAINER_SELECTOR, 2000);

                                    const tabElements = [...tabContainer.children];
                                    if (tabElements.length > 0) {
                                        tabElements[0].click();

                                        await new Promise(resolve => setTimeout(resolve, 100));
                                        await this.initializeFeedTabs(true);

                                        this.appState.updateState({
                                            currentFeedIndex: 0,
                                            feedTabs: this.appState.state.feedTabs.map((tab, i) => ({
                                                ...tab,
                                                isActive: i === 0
                                            }))
                                        });
                                    }

                                    // Restore the original handler
                                    this.handleFeedTabClick = originalHandleFeedTabClick;
                                } catch (error) {
                                    this.logger.error('Failed to initialize feed tabs after count switch', error);
                                }
                            }

                            this.handleNavigation(AppState.getCurrentPath(), true);

                            setTimeout(() => this.selectNearestVisiblePost(), 150);
                        }, 250);
                    } else {
                        this.logger.error('Target account not in dropdown, using first available');
                        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                    }
                })
                .catch(error => {
                    this.logger.error('Failed to find account menu items', error);
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                });
        } catch (error) {
            this.logger.error('Error in switch account', error);
        }
    }

    goProfile() {
        const profileLink = document.querySelector('[aria-label="Profile"][role="link"]');
        if (profileLink) {
            profileLink.click();
        }
    }

    goUserProfile() {
        if (this.reselectIfScrolledAway()) return;
        const { currentPost } = this.appState.state;

        try {
            if (currentPost) {
                const isRepost = currentPost.querySelector('[aria-label*="Reposted by"]') !== null;
                const profileLinks = currentPost.querySelectorAll('a[href*="/profile/"]');
                const authorLink = isRepost ? profileLinks[1] : profileLinks[0];

                if (authorLink) {
                    this.logger.debug('Found author profile link:', authorLink.href);
                    authorLink.click();
                    return;
                }
                this.logger.debug('No author profile link found in current post');
            }

            this.logger.debug('No author profile link found in current post');
        } catch (error) {
            this.logger.error('Error opening user profile', error);
        }
    }

    async handleOptionsAction(actionType, testId) {
        if (this.reselectIfScrolledAway()) return;
        const { currentPost } = this.appState.state;

        if (!currentPost) {
            this.logger.error('No current post');
            return;
        }

        if (!this.clickPostOptionsButton()) {
            this.logger.error('No more button');
            return;
        }

        try {
            await DOMUtils.waitForElement(MENU_ITEM_SELECTOR, 2000);
            const menuArray = Array.from(document.querySelectorAll(MENU_ITEM_SELECTOR));
            const actionBtn = menuArray.find(item => item.getAttribute('data-testid') === testId);
            actionBtn?.click();
        } catch (error) {
            this.logger.error(`Failed to ${actionType}`, error);
        }
    }

    clickPostOptionsButton() {
        const { currentPost } = this.appState.state;
        if (!currentPost) return;

        const optionsBtn = currentPost.querySelector('[data-testid="postDropdownBtn"]');
        if (!optionsBtn) {
            return false;
        }

        optionsBtn.click();
        return true;
    }

    resetFocus() {
        document.querySelectorAll(HIGHLIGHTED_LINK_SELECTOR).forEach(element => {
            element.classList.remove(HIGHLIGHTED_LINK_CLASS);
            element.blur();
        })
    }

    cleanup() {
        this.logger.debug('Starting cleanup');

        this.appState.cleanup();
        this.keyboardShortcutManager?.cleanup();
        this.shortcutsModal?.cleanup();

        window.removeEventListener('unload', this.boundCleanup);
        window.removeEventListener('popstate', this.boundHandleNavigation);
        document.removeEventListener('visibilitychange', this.boundHandleVisibilityChange);
        document.removeEventListener('click', this.boundHandlePhotoClick, true);

        this.logger.debug('Cleanup complete');
    }
}

new BlueSkyShortcuts();

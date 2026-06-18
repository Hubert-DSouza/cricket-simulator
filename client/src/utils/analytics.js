/**
 * PostHog Analytics Utility Helper
 * Safe wrappers for tracking events, pageviews/screens, and identifying users.
 */

export const trackEvent = (eventName, properties = {}) => {
  if (window.posthog) {
    try {
      window.posthog.capture(eventName, properties);
    } catch (error) {
      console.error('Error tracking PostHog event:', error);
    }
  }
};

export const trackScreen = (screenName, properties = {}) => {
  if (window.posthog) {
    try {
      window.posthog.capture('$pageview', {
        $current_url: window.location.href,
        screen_name: screenName,
        ...properties
      });
    } catch (error) {
      console.error('Error tracking PostHog pageview:', error);
    }
  }
};

export const identifyUser = (distinctId, userProperties = {}) => {
  if (window.posthog) {
    try {
      window.posthog.identify(distinctId, userProperties);
    } catch (error) {
      console.error('Error identifying PostHog user:', error);
    }
  }
};

'use strict';

const {chromium} = require(process.env.MC_PLAYWRIGHT_MODULE || 'playwright');

module.exports = () => chromium.launch({
  headless: true,
  executablePath: process.env.MC_QA_CHROMIUM_EXECUTABLE || undefined
});

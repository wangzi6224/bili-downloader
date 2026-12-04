# Privacy Policy

**Last updated: December 4, 2026**

## 1. Overview

Bili Downloader is a free and open-source desktop application distributed under the MIT License for Windows, macOS, and Linux.

The application is designed with a local-first approach. We respect your privacy and aim to minimize the collection and transmission of personal information.

## 2. Data Collection

Bili Downloader does not require users to register an account with the project.

The application does not collect personal information for advertising, analytics, user tracking, or commercial profiling. It does not include telemetry or operate a centralized server for processing user data.

We do not sell or monetize users' personal information.

## 3. Local Data Storage

The application may store the following information locally on your device to provide its functionality:

- Application settings and preferences.
- Platform account information and authentication cookies.
- Video links, parsing history, and download history.
- Download queues and subscription configurations.
- Downloaded videos, audio, subtitles, and related metadata.
- Application logs and diagnostic information.
- AI models and supporting software components.
- MCP server configuration and access tokens.

Video downloading, media processing, and AI-powered watermark removal are performed on your device without uploading your media files to a server operated by the project.

## 4. Authentication and Cookies

Bili Downloader supports authentication with third-party platforms, including Bilibili, YouTube, and Douyin.

Depending on the platform, users may authenticate through an official login page, import authentication cookies from a supported browser, or manually provide cookies.

Authentication information is stored locally and used to communicate with the corresponding platform. It is not transmitted to servers operated by the project.

Operating system credential protection mechanisms are used where supported by the applicable authentication implementation.

Users may remove their locally stored authentication information by signing out or removing their accounts from the application.

## 5. Network Communications

The application communicates with external services when necessary to provide its functionality, including:

- **Bilibili, YouTube, and Douyin:** authentication, content searches, metadata retrieval, subscription checks, and media downloads.
- **GitHub:** application update checks, release downloads, and supporting software downloads.
- **Hugging Face and ModelScope:** downloading AI model files required for local media processing.
- **SponsorBlock:** retrieving segment information when the corresponding feature is enabled.

Certain network requests, including update checks, authentication status checks, and configured subscription checks, may occur automatically in the background.

Third-party services may receive information necessary to process these requests, such as IP addresses, request metadata, content identifiers, and authentication information where applicable.

These services are governed by their respective privacy policies.

## 6. Clipboard Access

The application provides an optional clipboard monitoring feature to detect supported media links and simplify the download process.

Clipboard monitoring is performed locally and can be disabled in the application settings.

The application does not transmit clipboard contents for analytics or advertising purposes.

## 7. AI and MCP Integration

Bili Downloader provides an optional local Model Context Protocol (MCP) server that allows compatible AI clients to interact with the application.

The MCP server is disabled by default. When enabled, it listens on the local loopback interface and requires an authentication token.

Authorized MCP clients may access application information necessary to perform requested operations, including account status, video metadata, download history, task information, and application settings.

Bilibili authentication cookies are not exposed through the MCP interface.

Users should be aware that third-party AI clients may process information according to their own privacy policies, including potentially transmitting information to external AI services.

## 8. Data Retention and User Control

Locally stored information remains on the user's device until it is removed through the application or deleted manually.

Users can manage their accounts, application settings, download records, subscriptions, downloaded files, and MCP access.

Uninstalling the application may not automatically remove all locally stored application data or downloaded files.

## 9. Open Source and Transparency

Bili Downloader is an open-source project. Its source code is publicly available for inspection, allowing users to review its data handling, network communications, and security implementations.

Source code:

https://github.com/wangzi6224/bili-downloader

## 10. Changes to This Privacy Policy

This Privacy Policy may be updated to reflect changes in the application's functionality, data handling practices, or applicable requirements.

The latest version will be published in the official GitHub repository.

## 11. Contact

For privacy-related questions, concerns, or security issues, please contact the project maintainers through the official GitHub repository:

https://github.com/wangzi6224/bili-downloader/issues

Please do not include authentication cookies, passwords, access tokens, or other sensitive personal information in public issue reports.

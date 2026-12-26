import type { ReactNode } from "react";

// ============================================================================
// USER TYPES
// ============================================================================

export interface IUser {
    _id: string;
    githubId: string;
    name: string;
    username: string;
    email?: string;
    avatar_url: string;
    bio: string;
    repos_url: string;
    repositoryCount?: number;
    location: string;
    isAdmin: boolean;
    blocked: boolean;
    authProvider?: 'github' | 'local';
    plan?: Plan | string | null;
    lastLoginAt?: string;
    createdAt?: Date;
    updatedAt?: Date;
}

export type UserRole = 'admin' | 'user';

// ============================================================================
// REPOSITORY TYPES
// ============================================================================

export interface RepositoryOwner {
    login: string;
    id: number;
    node_id: string;
    avatar_url: string;
    gravatar_id: string;
    url: string;
    html_url: string;
    type: 'User' | 'Organization';
}

export interface RepositoryLicense {
    key: string;
    name: string;
    spdx_id: string;
    url: string | null;
    node_id: string;
}

export interface Repository {
    id: number;
    node_id: string;
    name: string;
    full_name: string;
    private: boolean;
    owner: RepositoryOwner;
    html_url: string;
    description: string | null;
    fork: boolean;
    url: string;
    clone_url: string;
    git_url: string;
    ssh_url: string;
    svn_url: string;
    homepage: string | null;
    size: number; // Size in KB
    stargazers_count: number;
    watchers_count: number;
    language: string | null;
    has_issues: boolean;
    has_projects: boolean;
    has_downloads: boolean;
    has_wiki: boolean;
    has_pages: boolean;
    has_discussions: boolean;
    forks_count: number;
    archived: boolean;
    disabled: boolean;
    open_issues_count: number;
    license: RepositoryLicense | null;
    topics: string[];
    visibility: 'public' | 'private' | 'internal';
    forks: number;
    open_issues: number;
    watchers: number;
    default_branch: string;
    created_at: string;
    updated_at: string;
    pushed_at: string;
}

export interface RepositoryCardData {
    id: number;
    name: string;
    clone_url: string;
    size: number;
    description: string | null;
    language: string | null;
    license: {
        name: string;
    } | null;
    full_name?: string;
    html_url?: string;
    private?: boolean;
    stargazers_count?: number;
    forks_count?: number;
    updated_at?: Date;
    created_at?: Date;
    default_branch?: string;
    owner?: {
        login: string;
        avatar_url: string;
    };
}

// ============================================================================
// PROJECT TYPES
// ============================================================================

export type ProjectType = "next" | "react" | "static" | "express" | "nest";
export type ProjectStatus = "active" | "failed" | "stopped";
export type PackageManagerEnumType = 'n/a' | 'npm' | 'pnpm' | 'yarn' | 'bun';

export interface IEnvironment {
    id: string;
    key: string;
    value: string;
    isVisible: boolean;
}

export interface EnvVariable {
    id?: string;
    key: string;
    value: string;
    visible?: boolean;
}

export interface ProjectFormData {
    _id?: string;
    name: string;
    description: string;
    clone_url: string;
    branch: string;
    port?: number;
    typescript: boolean;
    type: ProjectType;
    build_script: string;
    package_manager: PackageManagerEnumType;
    run_script: string;
    main_dir: string;
    status?: 'active' | 'failed' | 'stopped';
    is_deployed: boolean;
    environments: IEnvironment[];
    production_url?: string;
    created_at?: Date;
    updated_at?: Date;
}

export interface ProjectData {
    _id?: string;
    is_deployed?: boolean;
    name: string;
    clone_url: string;
    run_script: string;
    build_script: string;
    port: number | string;
    main_dir: string;
    type: "next" | "express" | "nest" | "static" | "react";
    typescript: boolean;
    envVars: Record<string, string>;
    status: "active" | "stopped" | "failed";
    url?: string;
    username?: string;
    pkg?: string;
}

export interface ProjectDetailsData {
    _id: string;
    name: string;
    username: string;
    clone_url: string;
    branch: string;
    main_dir: string;
    build_script: string;
    run_script: string;
    command: string;
    package_manager: string;
    port?: number;
    type: ProjectType;
    typescript: boolean;
    status: ProjectStatus;
    is_deployed: boolean;
    production_url: string;
    version: string;
    auto_deploy?: boolean;
    last_commit_sha?: string;
    last_deployed_at?: string;
    deploying?: boolean;
    machine?: string;
    stats?: ProjectStats;
    createdAt: string;
    updatedAt: string;
    environments: EnvVariable[];
}

export interface ProjectTypeConfig {
    image: string;
    value: ProjectType;
    label: string;
    description: string;
    requiresRunScript: boolean;
    requiresBuildScript: boolean;
    defaultRunScript: string;
    defaultBuildScript: string;
}

export interface PackageManager {
    value: string;
    label: string;
    runCmd: string;
    buildCmd: string;
    installCmd: string;
}

export type DetectedFramework =
    | 'next'
    | 'nest'
    | 'express'
    | 'vite'
    | 'astro'
    | 'cra'
    | 'react'
    | 'angular'
    | 'nuxt'
    | 'node'
    | 'static';

export interface DetectedApp {
    id: string;
    name: string;
    path: string;
    type: ProjectType;
    framework: DetectedFramework;
    frameworkLabel: string;
    typescript: boolean;
    packageManager: 'npm' | 'pnpm' | 'yarn';
    buildScript: string;
    runScript: string;
    confidence: 'high' | 'medium' | 'low';
    signals: string[];
}

export interface DetectedDirectory {
    path: string;
    name: string;
    framework: DetectedFramework | null;
    frameworkLabel: string | null;
    type: ProjectType | null;
    typescript: boolean;
}

export interface ProjectDetectionResult {
    branch: string;
    apps: DetectedApp[];
    directories: DetectedDirectory[];
    truncated: boolean;
}

// ============================================================================
// DEPLOYMENT TYPES
// ============================================================================

export type DeploymentStatus = "success" | "failed" | "pending";
export type DeploymentTrigger = "manual" | "redeploy" | "webhook" | "env-sync";

export interface DeploymentStep {
    type: string;
    text?: string;
    delay: number;
}

export interface DeployBodyType {
    name: string;
    repo: string;
    type: string;
    branch: string;
    typescript: boolean;
    run_script?: string;
    build_script?: string;
    main_dir: string;
    environments: IEnvironment[];
    port?: number;
    package_manager?: string;
    command?: string;
    machine?: string;
    auto_deploy?: boolean;
}

// ============================================================================
// MACHINE / PLAN / ADMIN TYPES
// ============================================================================

export type MachineStatus = "pending" | "preparing" | "ready" | "failed";
export type MachineAuthType = "password" | "privateKey";

export interface MachineSpecs {
    cpu_cores?: number;
    ram_mb?: number;
    storage_gb?: number;
    os?: string;
    arch?: string;
    hostname?: string;
    node_version?: string;
    npm_version?: string;
    nginx_version?: string;
    git_version?: string;
    pm2_version?: string;
    tools?: string[];
}

export interface Machine {
    _id: string;
    name: string;
    host: string;
    port: number;
    username: string;
    authType: MachineAuthType;
    scripts_path: string;
    status: MachineStatus;
    specs?: MachineSpecs;
    installed_tools?: string[];
    last_error?: string;
    prepared_at?: string;
    owner_username?: string;
    owner?: {
        _id: string;
        username: string;
        name?: string;
        email?: string;
        avatar_url?: string;
        blocked?: boolean;
    } | null;
    projectCount?: number;
    hasPassword?: boolean;
    hasPrivateKey?: boolean;
    password?: string;
    privateKey?: string;
    password_masked?: string;
    privateKey_masked?: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface DefaultMachineSummary {
    configured: boolean;
    name?: string;
    host?: string;
    port?: number;
    username?: string;
    authType?: MachineAuthType;
}

export interface AdminDefaultMachine {
    configured: boolean;
    _id?: string;
    name?: string;
    host?: string;
    port?: number;
    username?: string;
    authType?: MachineAuthType;
    scripts_path?: string;
    hasPassword?: boolean;
    hasPrivateKey?: boolean;
    updated_by_username?: string;
    tested_at?: string;
    prepared_at?: string;
    specs?: MachineSpecs;
    last_error?: string;
    updatedAt?: string;
}

export interface ProjectStats {
    requests?: number;
    bytes?: number;
    size_bytes?: number;
    updated_at?: string;
}

export interface PlanLimits {
    projects: number;
    deploymentsPerMonth: number;
    machines: number;
    customDomains: number;
}

export interface Plan {
    _id: string;
    name: string;
    slug: string;
    description: string;
    price: number;
    currency: string;
    interval: "month" | "year";
    limits: PlanLimits;
    features: string[];
    isActive: boolean;
    isDefault: boolean;
    subscriberCount?: number;
}

export interface AdminTotals {
    users: number;
    blockedUsers: number;
    projects: number;
    liveProjects: number;
    deployments: number;
    successfulDeployments: number;
    failedDeployments: number;
    machines: number;
    readyMachines: number;
    activePlans: number;
    requests: number;
    trafficBytes: number;
    storageBytes: number;
}

export interface AdminOverview {
    totals: AdminTotals;
    deploymentsTrend: Array<{
        _id: string;
        total: number;
        success: number;
        failed: number;
    }>;
    trafficByProject: Array<{
        _id: string;
        username: string;
        type: string;
        url: string;
        status: string;
        requests: number;
        bytes: number;
        size_bytes: number;
    }>;
    recentDeployments: Deployment[];
    recentUsers: IUser[];
}

export interface AdminUser extends IUser {
    projectCount: number;
    liveProjectCount: number;
    trafficBytes: number;
}

export interface AdminProject {
    _id: string;
    name: string;
    username: string;
    clone_url: string;
    branch: string;
    type: ProjectType;
    status: ProjectStatus;
    production_url: string;
    version: string;
    auto_deploy: boolean;
    last_deployed_at?: string;
    stats?: ProjectStats;
    deploymentCount?: number;
    updatedAt?: string;
    createdAt?: string;
}

export interface AdminSettings {
    _id?: string;
    emailNotifications: boolean;
    deploymentAlerts: boolean;
    securityAlerts: boolean;
    maintenanceMode: boolean;
    allowSignups: boolean;
    requireEmailVerification: boolean;
    platformName: string;
    platformUrl: string;
}

export interface Paginated<T> {
    data: T[];
    pagination: {
        total: number;
        page: number;
        limit: number;
        pages: number;
    };
}

export interface Author {
    name: string;
    email: string;
    date: string;
    avatar_url?: string;
}

export interface LastCommit {
    sha: string;
    commit_date: string;
    message: string;
    author: Author;
}

export interface Deployment {
    _id: string;
    project?: string;
    project_name: string;
    version: string;
    status: DeploymentStatus;
    trigger?: DeploymentTrigger;
    branch?: string;
    commit_sha?: string;
    username?: string;
    duration_ms?: number;
    logs?: string;
    error?: string;
    createdAt: string;
    updatedAt: string;
    last_commit?: LastCommit;
}

export interface DeploymentResult {
    status: "success" | "error";
    projectId?: string;
    url?: string;
    error_step?: string;
    message?: string;
}

export interface DeploymentLogsProps {
    logs: string[];
    isDeploying: boolean;
    projectName?: string;
    result?: DeploymentResult | null;
    celebrateSuccess?: boolean;
    onReset?: () => void;
}

// ============================================================================
// LOGS & MONITORING TYPES
// ============================================================================

export type LogLevel = "info" | "warn" | "error" | "debug";

export interface LogEntry {
    id: string;
    timestamp: string;
    level: "info" | "warn" | "error" | "debug";
    message: string;
}

export interface LogsEntry {
    id: string;
    timestamp: Date;
    level: LogLevel;
    message: string;
}

export interface TrafficData {
    time: string;
    requests: number;
    responseTime: number;
}

// ============================================================================
// METRICS TYPES
// ============================================================================

export interface ProjectMetrics {
    name?: string;
    cpu?: number;
    memory?: number;
    uptime?: number;
    status?: string;
    restarts?: number;
    serverUptime?: number;
    checkedAt?: string;
}

// ============================================================================
// CONTEXT TYPES
// ============================================================================

export interface AuthContextType {
    user: IUser | null;
    loading: boolean;
    initializing: boolean;
    error: string | null;
    isAuthenticated: boolean;
    isAdmin: boolean;
    repos: RepositoryCardData[];
    login: (username: string, password: string) => Promise<IUser>;
    logout: () => Promise<void>;
}

export interface DeployContextType {
    logs: string[];
    isDeploying: boolean;
    error: string | null;
    handleDeploy: (data: DeployBodyType) => Promise<void>;
    deploymentResult: DeploymentResult | null;
    resetDeploy: () => void;
}

// ============================================================================
// COMPONENT PROPS TYPES
// ============================================================================

export interface RepoCardProps {
    repo: RepositoryCardData;
    onDeploy?: (repo: RepositoryCardData) => void;
    showDeployButton?: boolean;
}

export interface RepoListProps {
    repositories: RepositoryCardData[];
    onDeploy?: (repo: RepositoryCardData) => void;
    isLoading?: boolean;
    emptyMessage?: string;
}

export interface LogoutButtonProps {
    children?: ReactNode;
    className?: string;
    variant?: "default" | "outline" | "ghost" | "link" | "secondary" | "destructive";
}

// ============================================================================
// THEME TYPES
// ============================================================================

export type Theme = "dark" | "light" | "system";

export type ThemeProviderProps = {
    children: React.ReactNode;
    defaultTheme?: Theme;
    storageKey?: string;
};

export type ThemeProviderState = {
    theme: Theme;
    setTheme: (theme: Theme) => void;
};

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface ProjectDetailsResponse {
    project: ProjectDetailsData;
    deployments: Deployment[];
    machine?: Machine | null;
    webhook?: {
        url: string;
        secret: string;
        auto_deploy: boolean;
        branch: string;
        verified?: boolean;
        verified_at?: string | null;
    };
    stats?: ProjectStats;
}

// ============================================================================
// MISC TYPES
// ============================================================================

export type Page = 'dashboard' | 'insights' | 'users' | 'settings';



export interface ProjectContextType {
    projects: ProjectData[];
    project: ProjectData | null;
    logs: string[];
    setLogs: (log : string) => void;
    getProjectsList: () => void;
    startServer: (projectId : string) => Promise<void>
    redeploy: (projectId : string) => Promise<void>
    stopServer: (projectId : string) => Promise<void>
    streamLogs: (projectId : string) => Promise<void>
    deleteProject: (projectId : string) => Promise<void>
    getProjectDetailsById: (projectId : string) => Promise<ProjectDetailsResponse | undefined>
    loading: boolean;
    stopping: boolean;
    redeploying: boolean;
    starting: boolean;
    deleting: boolean;
    error: string | null;
}

export interface DeploymentStep {
  type: string | 'command' | 'success' | 'deploy' | 'reset';
  text?: string;
  delay: number;
}

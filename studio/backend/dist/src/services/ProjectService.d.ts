/**
 * ProjectService — manages project lifecycle, scaffolding, file watching
 */
import { EventEmitter } from 'events';
import { Project, ProjectConfig, ProjectSummary, ProjectType, FileNode } from '../types';
export declare class ProjectService extends EventEmitter {
    private projects;
    private activeProject;
    private watcher;
    private recentProjectsPath;
    constructor();
    private loadRecentProjects;
    private saveRecentProjects;
    createProject(name: string, location: string, type: ProjectType, boardId: string, framework: string, language: string, acceleratorId: string, backend: string): Promise<Project>;
    private scaffoldProject;
    openProject(projectPath: string): Promise<Project>;
    getFileTree(projectId: string): Promise<FileNode[]>;
    private buildFileTree;
    readFile(projectId: string, filePath: string): Promise<string>;
    writeFile(projectId: string, filePath: string, content: string): Promise<void>;
    createFile(projectId: string, filePath: string): Promise<void>;
    deleteFile(projectId: string, filePath: string): Promise<void>;
    private startWatching;
    getRecentProjects(): ProjectSummary[];
    getProject(id: string): Project | undefined;
    getActiveProject(): Project | null;
    setActiveProject(id: string): void;
    updateProjectConfig(id: string, config: Partial<ProjectConfig>): Promise<Project>;
}
//# sourceMappingURL=ProjectService.d.ts.map
import {
  Person,
  FilterParams,
  PaginationMetadata,
  Space,
} from '@hypha-platform/core/client';

export type UseMeReturn = {
  /** `undefined` while loading; `null` when authenticated but no profile (GET /me 404). */
  person: Person | null | undefined;
  isLoading: boolean;
  meError?: Error;
};
export type UseMe = () => UseMeReturn;

export type UseMembersReturn = {
  persons: {
    data?: Person[];
    pagination?: PaginationMetadata;
  };
  spaces: {
    data?: Space[];
    pagination?: PaginationMetadata;
  };
  isLoading: boolean;
  error?: unknown;
  updateMembers?: () => Promise<void>;
};

export type UseMembersProps = {
  page?: number;
  pageSize?: number;
  filter?: FilterParams<Person>;
  spaceSlug?: string;
  searchTerm?: string;
  refreshInterval?: number;
};

export type UseMembers = (props: UseMembersProps) => UseMembersReturn;

export type UseMemberSpacesReturn = {
  members: Person[];
  pagination?: PaginationMetadata;
  isLoading: boolean;
};
export type UseMemberSpaces = () => UseMemberSpacesReturn;

export type EditProfileData = {
  name: string;
  surname: string;
  nickname: string;
  description: string;
  leadImageUrl: string;
  id: number | null;
};

export interface UseUploadThingFileUploaderProps {
  onUploadComplete?: (url: string) => void;
}

export type UseUploadThingFileUploaderReturn = {
  isUploading: boolean;
  uploadedFile: string | null;
  setUploadedFile: (file: string | null) => void;
  handleDrop: (files: File[]) => Promise<void>;
};

export type UseUploadThingFileUploader = (
  props: UseUploadThingFileUploaderProps,
) => UseUploadThingFileUploaderReturn;

export type PostAuthRedirectPathParams = {
  pathname: string;
  lang?: string;
  baseRedirectPath: string;
  consume?: boolean;
};

export type ResolvePostAuthRedirectPathOrDefault = (
  params: PostAuthRedirectPathParams,
) => string;

export type ProfileAuthUser = {
  id: string;
  wallet?: {
    address?: `0x${string}`;
  };
};

export type ProfileAuthHook = {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: ProfileAuthUser | null;
  login: () => void;
  logout: (redirect?: boolean) => void;
  isLoggingIn: boolean;
  setLoggingIn: (value: boolean) => void;
  /** A sign-out has started and the session has not ended yet. */
  isLoggingOut?: boolean;
};

export type ProfileUseAuthentication = () => ProfileAuthHook;

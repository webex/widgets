import React, {useEffect, useRef, useState} from 'react';
import {Divider, Icon, Searchfield, Text} from '@momentum-design/components/dist/react';
import {AgentStateMenuProps} from './granular-agent-state.types';
import {granularAgentStateLabels} from './constant';

const AgentStateMenu: React.FunctionComponent<AgentStateMenuProps> = ({
  idleCodes,
  isMultiChannel,
  isPending = false,
  onSetAvailable,
  onSetIdle,
  onManageChannels,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const query = searchQuery.trim().toLowerCase();
  const isSearching = query.length > 0;
  // Desktop lists idle reasons alphabetically; the SDK returns them in server order.
  const filteredIdleCodes = idleCodes
    .filter((code) => code.name.toLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Like the desktop, focus the search field when the menu opens (once it has rendered and is focusable).
  const searchRef = useRef<React.ElementRef<typeof Searchfield>>(null);
  useEffect(() => {
    const search = searchRef.current;
    search?.updateComplete.then(() => search.focus());
  }, []);

  return (
    <div className="granular-state-menu" data-testid="granular-state-menu">
      <Searchfield
        ref={searchRef}
        className="granular-state-search"
        placeholder={granularAgentStateLabels.search}
        dataAriaLabel={granularAgentStateLabels.search}
        value={searchQuery}
        onInput={(event) => setSearchQuery(event.target.value)}
        data-testid="granular-state-search"
      />
      {!isSearching && (
        <button
          type="button"
          className="granular-state-menu-item granular-state-set-available"
          disabled={isPending}
          onClick={onSetAvailable}
          data-testid="granular-state-set-available"
        >
          <Icon name="active-presence-small-filled" className="granular-state-available-icon" size={1} title="" />
          <Text tagname="span" type="body-midsize-regular">
            {isMultiChannel ? granularAgentStateLabels.setAvailableAllChannels : granularAgentStateLabels.available}
          </Text>
        </button>
      )}
      {!isSearching && isMultiChannel && (
        <>
          <button
            type="button"
            className="granular-state-menu-item granular-state-manage-channels"
            disabled={isPending}
            onClick={onManageChannels}
            data-testid="granular-state-manage-channels"
          >
            <Text tagname="span" type="body-midsize-regular">
              {granularAgentStateLabels.manageChannelAvailability}
            </Text>
            <Icon name="arrow-right-bold" size={1} title="" />
          </button>
          <Divider />
          <Text tagname="span" type="body-midsize-bold" className="granular-state-menu-heading">
            {granularAgentStateLabels.setIdleAllChannels}
          </Text>
          <Text tagname="span" type="body-midsize-regular" className="granular-state-menu-subheading">
            {granularAgentStateLabels.selectReason}
          </Text>
        </>
      )}
      <div className="granular-state-idle-list" data-testid="granular-state-idle-list">
        {filteredIdleCodes.map((code) => (
          <button
            key={code.id}
            type="button"
            className="granular-state-menu-item"
            disabled={isPending}
            onClick={() => onSetIdle(code)}
            data-testid={`granular-state-idle-code-${code.id}`}
          >
            <Icon name="recents-presence-filled" className="granular-state-idle-icon" size={1} title="" />
            <Text tagname="span" type="body-midsize-regular">
              {code.name}
            </Text>
          </button>
        ))}
        {isSearching && filteredIdleCodes.length === 0 && (
          <Text tagname="span" type="body-midsize-regular" className="granular-state-no-match">
            {granularAgentStateLabels.noMatchFound}
          </Text>
        )}
      </div>
    </div>
  );
};

export default AgentStateMenu;
